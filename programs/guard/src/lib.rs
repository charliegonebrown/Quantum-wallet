//! Talon Guard: a vault for SOL and tokens with a daily limit, a waiting
//! period and a recovery key. See [`rules`] for what it allows. This file reads
//! accounts, asks the rules, and moves the lamports; [`tokens`] does the same
//! for tokens.
//!
//! The owner and the recovery key are any accounts that can sign. In Talon both
//! are Falcon-512 accounts, which sign through Vector.
#![no_std]

use pinocchio::{
    cpi::{Seed, Signer},
    error::ProgramError,
    sysvars::{clock::Clock, rent::Rent, Sysvar},
    AccountView, Address, ProgramResult,
};
use pinocchio_system::instructions::CreateAccountAllowPrefund;

pub mod rules;
pub mod tokens;
use rules::{Key, Vault, LEN};

pinocchio::program_entrypoint_with_r2!(process_instruction);
pinocchio::no_allocator!();
pinocchio::nostd_panic_handler!();

const SEED: &[u8] = b"vault";

impl From<rules::Error> for ProgramError {
    fn from(error: rules::Error) -> Self {
        ProgramError::Custom(error as u32)
    }
}

fn number(data: &[u8], at: usize) -> Result<[u8; 8], ProgramError> {
    data.get(at..at + 8)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or(ProgramError::InvalidInstructionData)
}
fn key(data: &[u8], at: usize) -> Result<Key, ProgramError> {
    data.get(at..at + 32)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or(ProgramError::InvalidInstructionData)
}
fn exactly(data: &[u8], len: usize) -> ProgramResult {
    if data.len() != len {
        return Err(ProgramError::InvalidInstructionData);
    }
    Ok(())
}
fn signer(account: &AccountView) -> Result<Key, ProgramError> {
    if !account.is_signer() {
        return Err(ProgramError::MissingRequiredSignature);
    }
    Ok(*account.address().as_array())
}
fn now() -> Result<i64, ProgramError> {
    Ok(Clock::get()?.unix_timestamp)
}

/// Only this program writes its accounts, and only `create` makes one.
fn load(program: &Address, vault: &AccountView) -> Result<Vault, ProgramError> {
    if !vault.owned_by(program) {
        return Err(ProgramError::InvalidAccountOwner);
    }
    // SAFETY: the only borrow of any account's data, and it ends here.
    Ok(Vault::read(unsafe { vault.borrow_unchecked() })?)
}
/// The system program's address: all zeros.
const SYSTEM: [u8; 32] = [0; 32];

/// Checked here, not left to the runtime, so a wrong account fails with a plain reason.
fn writable(account: &AccountView) -> ProgramResult {
    if !account.is_writable() {
        return Err(ProgramError::InvalidAccountData);
    }
    Ok(())
}

fn store(vault: &mut AccountView, state: &Vault) -> ProgramResult {
    writable(vault)?;
    // SAFETY: the only borrow of any account's data, and it ends here.
    Ok(state.write(unsafe { vault.borrow_unchecked_mut() })?)
}

/// What the vault holds above its rent.
fn free(vault: &AccountView) -> Result<u64, ProgramError> {
    let rent = Rent::get()?.try_minimum_balance(vault.data_len())?;
    Ok(vault.lamports().saturating_sub(rent))
}
fn pay(vault: &mut AccountView, to: &mut AccountView, lamports: u64) -> ProgramResult {
    writable(to)?;
    let left = vault
        .lamports()
        .checked_sub(lamports)
        .ok_or(ProgramError::InsufficientFunds)?;
    vault.set_lamports(left);
    // Read after the line above: the receiver may be the vault itself.
    let total = to
        .lamports()
        .checked_add(lamports)
        .ok_or(ProgramError::ArithmeticOverflow)?;
    to.set_lamports(total);
    Ok(())
}

pub fn process_instruction(
    program: &Address,
    accounts: &mut [AccountView],
    data: &[u8],
) -> ProgramResult {
    let Some((&tag, data)) = data.split_first() else {
        return Err(ProgramError::InvalidInstructionData);
    };
    match tag {
        // Create: recovery, limit, delay. [payer (signer), owner (signer), vault, system program]
        0 => {
            let [payer, owner, vault, system] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 48)?;
            if system.address().as_array() != &SYSTEM {
                return Err(ProgramError::IncorrectProgramId);
            }
            signer(payer)?;
            writable(payer)?;
            writable(vault)?;
            let owner = signer(owner)?;
            let limit = u64::from_le_bytes(number(data, 32)?);
            let delay = i64::from_le_bytes(number(data, 40)?);
            let (address, bump) = Address::find_program_address(&[SEED, &owner], program);
            if vault.address() != &address {
                return Err(ProgramError::InvalidSeeds);
            }
            let state = Vault::create(bump, owner, key(data, 0)?, limit, delay, now()?)?;
            let bump = [bump];
            let seeds = [Seed::from(SEED), Seed::from(&owner), Seed::from(&bump)];
            // Fails if the account exists: a vault is never started over.
            CreateAccountAllowPrefund::with_minimum_balance(payer, vault, LEN as u64, program, None)?
                .invoke_signed(&[Signer::from(&seeds)])?;
            store(vault, &state)
        }
        // Spend: amount. [owner (signer), vault, receiver]
        1 => {
            let [owner, vault, to] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 8)?;
            let amount = u64::from_le_bytes(number(data, 0)?);
            let mut state = load(program, vault)?;
            state.spend(&signer(owner)?, amount, free(vault)?, now()?)?;
            store(vault, &state)?;
            pay(vault, to, amount)
        }
        // Request a transfer: amount, receiver. [owner (signer), vault]
        2 => {
            let [owner, vault] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 40)?;
            let amount = u64::from_le_bytes(number(data, 0)?);
            let mut state = load(program, vault)?;
            state.request_transfer(&signer(owner)?, amount, key(data, 8)?, now()?)?;
            store(vault, &state)
        }
        // Change settings: limit, delay, recovery. [owner (signer), vault]
        3 => {
            let [owner, vault] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 48)?;
            let limit = u64::from_le_bytes(number(data, 0)?);
            let delay = i64::from_le_bytes(number(data, 8)?);
            let mut state = load(program, vault)?;
            state.request_settings(&signer(owner)?, limit, delay, key(data, 16)?, now()?)?;
            store(vault, &state)
        }
        // Execute: id. [vault, receiver]. For settings the receiver is ignored.
        4 => {
            let [vault, to] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 8)?;
            let id = u64::from_le_bytes(number(data, 0)?);
            let mut state = load(program, vault)?;
            let moved = state.execute(id, to.address().as_array(), free(vault)?, now()?)?;
            store(vault, &state)?;
            if moved > 0 {
                pay(vault, to, moved)?;
            }
            Ok(())
        }
        // Cancel: id. [owner or recovery (signer), vault]
        5 => {
            let [who, vault] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 8)?;
            let mut state = load(program, vault)?;
            state.cancel(&signer(who)?, u64::from_le_bytes(number(data, 0)?))?;
            store(vault, &state)
        }
        // Freeze: 1, or 0 to thaw. [recovery (signer), vault]
        6 => {
            let [recovery, vault] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            let &[frozen @ (0 | 1)] = data else {
                return Err(ProgramError::InvalidInstructionData);
            };
            let mut state = load(program, vault)?;
            state.freeze(&signer(recovery)?, frozen == 1)?;
            store(vault, &state)
        }
        // Recover. [recovery (signer), new owner (signer), vault]. The new owner
        // signs too, so the vault can't go to an address nobody can use.
        7 => {
            let [recovery, owner, vault] = accounts else {
                return Err(ProgramError::NotEnoughAccountKeys);
            };
            exactly(data, 0)?;
            let mut state = load(program, vault)?;
            state.recover(&signer(recovery)?, signer(owner)?)?;
            store(vault, &state)
        }
        8 => tokens::open(program, accounts, data),
        9 => tokens::spend(program, accounts, data),
        10 => tokens::request(program, accounts, data),
        11 => tokens::set_limit(program, accounts, data),
        12 => tokens::execute(program, accounts, data),
        13 => tokens::cancel(program, accounts, data),
        14 => tokens::tidy(program, accounts, data),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}
