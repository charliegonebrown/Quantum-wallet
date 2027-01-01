//! A program that a site with bad intentions might bring along. It does one
//! thing while somebody looks, and another when it counts. Talon's tests use it
//! to see that Solana holds a transaction to what its owner was shown. It is never
//! deployed.
//!
//! Accounts: `[switch, purse, opened, ...]`. The purse and `opened` are addresses
//! of its own: it signs for both, pays with one and makes an account at the other.
//!
//! Data: the bumps of those two, the length of a first script (u16), then two
//! scripts. It runs the first while the switch holds no SOL, and the second once
//! it does. A script is a row of calls to other programs, each written as
//! `[program, count, accounts..., length (u16), data...]`, with programs and
//! accounts by their place above. They get whatever signatures this one was given.
#![no_std]

use core::array::from_fn;
use pinocchio::{
    cpi::{invoke_signed_with_bounds, Seed, Signer},
    error::ProgramError,
    instruction::{InstructionAccount, InstructionView},
    AccountView, Address, ProgramResult,
};

pinocchio::program_entrypoint!(process_instruction);
pinocchio::no_allocator!();
pinocchio::nostd_panic_handler!();

/// The most accounts that one call names.
const MOST: usize = 8;

/// Takes so many bytes off the front.
fn take<'a>(script: &mut &'a [u8], many: usize) -> Result<&'a [u8], ProgramError> {
    let (bytes, rest) = script
        .split_at_checked(many)
        .ok_or(ProgramError::InvalidInstructionData)?;
    *script = rest;
    Ok(bytes)
}
fn length(script: &mut &[u8]) -> Result<usize, ProgramError> {
    let bytes = take(script, 2)?;
    Ok(usize::from(bytes[0]) | usize::from(bytes[1]) << 8)
}

pub fn process_instruction(_: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
    let accounts = &*accounts;
    let [switch, purse, opened, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    let mut rest = data;
    let bumps = take(&mut rest, 2)?;
    let first = length(&mut rest)?;
    let looked = take(&mut rest, first)?;
    let mut script = if switch.lamports() == 0 { looked } else { rest };

    let (a, b) = ([bumps[0]], [bumps[1]]);
    let (a, b) = ([Seed::from(b"purse"), Seed::from(&a)], [Seed::from(b"opened"), Seed::from(&b)]);
    let signers = [Signer::from(&a), Signer::from(&b)];
    let at = |place: u8| accounts.get(usize::from(place)).ok_or(ProgramError::NotEnoughAccountKeys);

    while !script.is_empty() {
        let head = take(&mut script, 2)?;
        let (program, count) = (at(head[0])?, usize::from(head[1]));
        let places = take(&mut script, count)?;
        if count > MOST {
            return Err(ProgramError::InvalidInstructionData);
        }
        let mut views = [switch; MOST];
        for (view, place) in views.iter_mut().zip(places) {
            *view = at(*place)?;
        }
        let given: [InstructionAccount; MOST] = from_fn(|i| {
            let (view, address) = (views[i], views[i].address());
            let own = address == purse.address() || address == opened.address();
            InstructionAccount::new(address, view.is_writable(), own || view.is_signer())
        });
        let many = length(&mut script)?;
        let call = InstructionView {
            program_id: program.address(),
            accounts: &given[..count],
            data: take(&mut script, many)?,
        };
        invoke_signed_with_bounds::<MOST, &AccountView>(&call, &views[..count], &signers)?;
    }
    Ok(())
}
