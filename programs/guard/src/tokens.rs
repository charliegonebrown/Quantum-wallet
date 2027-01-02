//! Tokens in a vault. The vault's address owns ordinary token accounts, so
//! anyone can send tokens to it. They leave only through here, by the rules of
//! the token's [`Pocket`], with the vault's own signature.

use pinocchio::{
    cpi::{invoke_signed, Seed, Signer},
    error::ProgramError,
    instruction::{InstructionAccount, InstructionView},
    AccountView, Address, ProgramResult,
};
use pinocchio_system::instructions::CreateAccountAllowPrefund;

use crate::{
    exactly, key, load, now, number, pay,
    rules::{Error, Pocket, Vault, POCKET_LEN},
    signer, writable, SEED, SYSTEM,
};

/// The Token program, and the one that makes each wallet's usual token accounts.
pub const TOKEN: Address = Address::from_str_const("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const USUAL: Address = Address::from_str_const("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
/// SOL as a token. An account for it can be sent plain SOL too, which the Token
/// program counts only once it is asked to.
const WRAPPED: Address = Address::from_str_const("So11111111111111111111111111111111111111112");
const POCKET: &[u8] = b"token";
const MINT_LEN: usize = 82;

/// Only this program writes its accounts, and only `open` makes a pocket.
fn load_pocket(program: &Address, pocket: &AccountView, vault: &AccountView) -> Result<Pocket, ProgramError> {
    if !pocket.owned_by(program) {
        return Err(ProgramError::InvalidAccountOwner);
    }
    // SAFETY: the only borrow of any account's data, and it ends here.
    Ok(Pocket::read(unsafe { pocket.borrow_unchecked() }, vault.address().as_array())?)
}

fn store_pocket(pocket: &mut AccountView, state: &Pocket) -> ProgramResult {
    writable(pocket)?;
    // SAFETY: the only borrow of any account's data, and it ends here.
    Ok(state.write(unsafe { pocket.borrow_unchecked_mut() })?)
}

fn of_mint(pocket: &Pocket, mint: &AccountView) -> ProgramResult {
    if mint.address().as_array() != &pocket.mint {
        return Err(Error::WrongToken.into());
    }
    Ok(())
}

/// What a token account holds. The Token program checks everything else about it.
fn held(account: &AccountView) -> Result<u64, ProgramError> {
    if !account.owned_by(&TOKEN) {
        return Err(ProgramError::InvalidAccountOwner);
    }
    // SAFETY: the only borrow of any account's data, and it ends here.
    Ok(u64::from_le_bytes(number(unsafe { account.borrow_unchecked() }, 64)?))
}

/// The token account that wallets show for `owner` and `mint`.
fn usual(owner: &[u8; 32], mint: &[u8; 32]) -> Address {
    Address::find_program_address(&[owner, TOKEN.as_array(), mint], &USUAL).0
}

/// Runs an instruction of the Token program that the vault signs. Its address
/// comes from its first owner's, which the pocket keeps.
fn as_vault<const N: usize>(
    state: &Vault,
    pocket: &Pocket,
    accounts: [InstructionAccount; N],
    views: [&AccountView; N],
    data: &[u8],
) -> ProgramResult {
    let bump = [state.bump];
    let seeds = [Seed::from(SEED), Seed::from(&pocket.maker), Seed::from(&bump)];
    let call = InstructionView { program_id: &TOKEN, accounts: &accounts, data };
    invoke_signed(&call, &views, &[Signer::from(&seeds)])
}

/// TransferChecked: the Token program makes sure that the vault owns `from`
/// and that both accounts hold this mint.
fn send(
    vault: &AccountView,
    state: &Vault,
    pocket: &Pocket,
    [mint, from, to]: [&AccountView; 3],
    amount: u64,
) -> ProgramResult {
    of_mint(pocket, mint)?;
    // SAFETY: the only borrow of any account's data, and it ends here.
    let decimals = *unsafe { mint.borrow_unchecked() }.get(44).ok_or(ProgramError::InvalidAccountData)?;
    let mut data = [12, 0, 0, 0, 0, 0, 0, 0, 0, decimals];
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    as_vault(
        state,
        pocket,
        [
            InstructionAccount::writable(from.address()),
            InstructionAccount::readonly(mint.address()),
            InstructionAccount::writable(to.address()),
            InstructionAccount::readonly_signer(vault.address()),
        ],
        [from, mint, to, vault],
        &data,
    )
}

/// Open a pocket: the vault's first owner. [payer (signer), vault, mint, pocket, system program].
/// Anyone may, for any vault: a new pocket allows nothing. Opening it again does nothing.
pub fn open(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [payer, vault, mint, pocket, system] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 32)?;
    if system.address().as_array() != &SYSTEM {
        return Err(ProgramError::IncorrectProgramId);
    }
    signer(payer)?;
    writable(payer)?;
    writable(pocket)?;
    let (state, maker) = (load(program, vault)?, key(data, 0)?);
    if vault.address() != &Address::derive_address(&[SEED, &maker], Some(state.bump), program) {
        return Err(ProgramError::InvalidSeeds);
    }
    if !mint.owned_by(&TOKEN) || mint.data_len() != MINT_LEN {
        return Err(Error::WrongToken.into());
    }
    let (vault, mint) = (vault.address().as_array(), mint.address().as_array());
    let (address, bump) = Address::find_program_address(&[POCKET, vault, mint], program);
    if pocket.address() != &address {
        return Err(ProgramError::InvalidSeeds);
    }
    if pocket.owned_by(program) {
        return Ok(());
    }
    let bytes = [bump];
    let seeds = [Seed::from(POCKET), Seed::from(vault), Seed::from(mint), Seed::from(&bytes)];
    CreateAccountAllowPrefund::with_minimum_balance(payer, pocket, POCKET_LEN as u64, program, None)?
        .invoke_signed(&[Signer::from(&seeds)])?;
    store_pocket(pocket, &Pocket::open(bump, *vault, *mint, maker))
}

/// Send now, within the token's limit for the day: amount.
/// [owner (signer), vault, pocket, mint, from, to, Token program]
pub fn spend(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [owner, vault, pocket, mint, from, to, _token] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 8)?;
    let amount = u64::from_le_bytes(number(data, 0)?);
    let state = load(program, vault)?;
    let mut token = load_pocket(program, pocket, vault)?;
    token.spend(&state, &signer(owner)?, amount, held(from)?, now()?)?;
    store_pocket(pocket, &token)?;
    send(vault, &state, &token, [mint, from, to], amount)
}

/// Ask to send: amount, the receiver's wallet. [owner (signer), vault, pocket, mint].
/// The mint is there so that what the owner signs names the token.
pub fn request(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [owner, vault, pocket, mint] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 40)?;
    let amount = u64::from_le_bytes(number(data, 0)?);
    let state = load(program, vault)?;
    let mut token = load_pocket(program, pocket, vault)?;
    of_mint(&token, mint)?;
    token.request(&state, &signer(owner)?, amount, key(data, 8)?, now()?)?;
    store_pocket(pocket, &token)
}

/// Change the token's daily limit: limit. [owner (signer), vault, pocket, mint]
pub fn set_limit(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [owner, vault, pocket, mint] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 8)?;
    let state = load(program, vault)?;
    let mut token = load_pocket(program, pocket, vault)?;
    of_mint(&token, mint)?;
    token.set_limit(&state, &signer(owner)?, u64::from_le_bytes(number(data, 0)?), now()?)?;
    store_pocket(pocket, &token)
}

/// Do what waited: id. [vault, pocket], and to send tokens also [mint, from, to, Token program].
pub fn execute(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [vault, pocket, rest @ ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 8)?;
    let state = load(program, vault)?;
    let mut token = load_pocket(program, pocket, vault)?;
    let id = u64::from_le_bytes(number(data, 0)?);
    let has = match rest {
        [_, from, _, _] => held(from)?,
        _ => 0,
    };
    let Some((amount, wallet)) = token.execute(&state, id, has, now()?)? else {
        return store_pocket(pocket, &token);
    };
    let [mint, from, to, _token] = rest else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    // Anyone may call this, so they don't get to choose which of the receiver's accounts it lands in.
    if to.address() != &usual(&wallet, &token.mint) {
        return Err(Error::WrongReceiver.into());
    }
    store_pocket(pocket, &token)?;
    send(vault, &state, &token, [mint, from, to], amount)
}

/// Stop what waits: id. [owner or recovery (signer), vault, pocket]
pub fn cancel(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [who, vault, pocket] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 8)?;
    let state = load(program, vault)?;
    let mut token = load_pocket(program, pocket, vault)?;
    token.cancel(&state, &signer(who)?, u64::from_le_bytes(number(data, 0)?))?;
    store_pocket(pocket, &token)
}

/// Once the vault has none of a token, close its account for it, and its pocket
/// if that allows nothing: their rent goes back to the owner.
/// [vault, pocket, from, owner, Token program]. Anyone may: there is nothing to choose.
pub fn tidy(program: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [vault, pocket, from, owner, _token] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    exactly(data, 0)?;
    let state = load(program, vault)?;
    let token = load_pocket(program, pocket, vault)?;
    if state.frozen {
        return Err(Error::Frozen.into());
    }
    if owner.address().as_array() != &state.owner {
        return Err(Error::WrongReceiver.into());
    }
    if from.address() != &usual(vault.address().as_array(), &token.mint) {
        return Err(Error::WrongToken.into());
    }
    if from.owned_by(&TOKEN) {
        // Count everything first: closing would hand the rest to the owner at once, past the limit and the wait.
        if &token.mint == WRAPPED.as_array() {
            as_vault(&state, &token, [InstructionAccount::writable(from.address())], [from], &[17])?; // SyncNative
        }
        // More of it came in meanwhile: that is no failure, there is just nothing to tidy.
        if held(from)? > 0 {
            return Ok(());
        }
        as_vault(
            &state,
            &token,
            [
                InstructionAccount::writable(from.address()),
                InstructionAccount::writable(owner.address()),
                InstructionAccount::readonly_signer(vault.address()),
            ],
            [from, owner, vault],
            &[9], // CloseAccount
        )?;
    }
    if token.idle(&state) {
        writable(pocket)?;
        let rent = pocket.lamports();
        pay(pocket, owner, rent)?;
        pocket.close()?;
    }
    Ok(())
}
