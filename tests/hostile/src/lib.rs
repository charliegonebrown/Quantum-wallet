//! A program that a site with bad intentions might bring along. It does nothing
//! while somebody looks, and something else when it counts. Talon's tests use it
//! to see that Solana holds a transaction to what its owner was shown. It is never
//! deployed.
//!
//! Accounts: `[switch, program, a, b, c]`. Once the switch holds any SOL, it
//! passes its data on to the program, as an instruction with a, b and c, and with
//! whatever signatures it was given.
#![no_std]

use pinocchio::{
    cpi::invoke,
    error::ProgramError,
    instruction::{InstructionAccount, InstructionView},
    AccountView, Address, ProgramResult,
};

pinocchio::program_entrypoint!(process_instruction);
pinocchio::no_allocator!();
pinocchio::nostd_panic_handler!();

fn as_given(account: &AccountView) -> InstructionAccount<'_> {
    match (account.is_writable(), account.is_signer()) {
        (true, true) => InstructionAccount::writable_signer(account.address()),
        (true, false) => InstructionAccount::writable(account.address()),
        (false, true) => InstructionAccount::readonly_signer(account.address()),
        (false, false) => InstructionAccount::readonly(account.address()),
    }
}

pub fn process_instruction(_: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let [switch, program, a, b, c] = &*accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    if switch.lamports() == 0 {
        return Ok(());
    }
    let given = [as_given(a), as_given(b), as_given(c)];
    invoke(&InstructionView { program_id: program.address(), accounts: &given, data }, &[a, b, c])
}
