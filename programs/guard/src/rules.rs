//! What a vault allows, and nothing about Solana: the state as bytes, and one
//! function for each thing that can be asked of it. Each checks everything
//! before it changes anything.
//!
//! Two keys. The owner, on the phone, spends up to `limit` a day at once;
//! anything more waits `delay` seconds. The recovery key, kept offline, can
//! stop what waits, freeze the vault and name a new owner. It can't spend.
//!
//! - A thief with the owner's key gets a day's limit at a time, until the
//!   recovery key freezes the vault.
//! - A thief with the recovery file can take the vault over, and so can whoever
//!   else has that file, as often as they like. What they take beyond the limit
//!   waits, and each takeover cancels it.
//!
//! SOL is in the vault itself. Each token in it has a [`Pocket`]: a daily limit
//! and a waiting slot of its own, under the vault's keys, delay and freeze. A
//! pocket starts with a limit of nothing, so all of its token waits.

pub type Key = [u8; 32];

/// A vault. The first ones were made without `maker`, and stay as they are.
pub const LEN: usize = 216;
pub const FIRST_LEN: usize = 184;
pub const POCKET_LEN: usize = 192;
pub const DAY: i64 = 86_400;
pub const MIN_DELAY: i64 = 60;
pub const MAX_DELAY: i64 = 30 * DAY;

const TAG: u8 = 1;
const POCKET_TAG: u8 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// The account isn't a vault.
    NotAVault = 0,
    /// The signer isn't the key this takes.
    WrongSigner = 1,
    /// The recovery key froze the vault.
    Frozen = 2,
    /// More than is left of today's limit.
    OverLimit = 3,
    /// Something waits already: one at a time.
    Busy = 4,
    /// Nothing waits, or not what was named.
    NotWaiting = 5,
    /// It has not waited long enough.
    TooEarly = 6,
    /// The receiver isn't the one that was requested.
    WrongReceiver = 7,
    /// An amount of nothing, a delay out of range, or keys that can't be.
    BadValue = 8,
    /// More than the vault holds above its rent, or of this token.
    NotEnough = 9,
    /// Not this vault's pocket for this token.
    WrongToken = 10,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waiting {
    Nothing,
    Transfer { amount: u64, to: Key },
    Settings { limit: u64, delay: i64, recovery: Key },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Vault {
    pub bump: u8,
    pub owner: Key,
    pub recovery: Key,
    /// Lamports the owner can spend at once in a window of a day.
    pub limit: u64,
    /// Seconds that anything else waits.
    pub delay: i64,
    /// When the window began, and what was spent in it.
    pub window: i64,
    pub spent: u64,
    pub frozen: bool,
    pub waiting: Waiting,
    /// When what waits may be done.
    pub ready: i64,
    /// Counts requests, so a signature that names one never means another.
    pub id: u64,
    /// Goes up at each freeze and takeover: what waits in a pocket from before is void.
    pub epoch: u32,
    /// Whose key the vault's address comes from: its first owner. `None` in
    /// the first vaults, which have no room for it.
    pub maker: Option<Key>,
}

// The bytes of an account are read and written as arrays, whose size the
// compiler knows, so nothing here can reach past their end.
fn word<const N: usize>(data: &[u8; N], at: usize) -> [u8; 8] {
    let mut bytes = [0; 8];
    bytes.copy_from_slice(&data[at..at + 8]);
    bytes
}
fn key<const N: usize>(data: &[u8; N], at: usize) -> Key {
    let mut bytes = [0; 32];
    bytes.copy_from_slice(&data[at..at + 32]);
    bytes
}
fn epoch<const N: usize>(data: &[u8; N]) -> u32 {
    let mut bytes = [0; 4];
    bytes.copy_from_slice(&data[4..8]);
    u32::from_le_bytes(bytes)
}

/// `amount` more within a day's `limit`: when the window began now, and what is spent in it.
fn within_day(limit: u64, window: i64, spent: u64, amount: u64, now: i64) -> Result<(i64, u64), Error> {
    let over = now.saturating_sub(window) >= DAY;
    let after = if over { 0 } else { spent }.checked_add(amount).ok_or(Error::OverLimit)?;
    if after > limit {
        return Err(Error::OverLimit);
    }
    Ok((if over { now } else { window }, after))
}

impl Vault {
    pub fn read(data: &[u8]) -> Result<Self, Error> {
        let (data, rest) = data.split_first_chunk::<FIRST_LEN>().ok_or(Error::NotAVault)?;
        let maker = match rest.len() {
            0 => None,
            _ => Some(rest.try_into().map_err(|_| Error::NotAVault)?),
        };
        if data[0] != TAG {
            return Err(Error::NotAVault);
        }
        let amount = u64::from_le_bytes(word(data, 128));
        let named = key(data, 144);
        Ok(Self {
            bump: data[1],
            owner: key(data, 8),
            recovery: key(data, 40),
            limit: u64::from_le_bytes(word(data, 72)),
            delay: i64::from_le_bytes(word(data, 80)),
            window: i64::from_le_bytes(word(data, 88)),
            spent: u64::from_le_bytes(word(data, 96)),
            frozen: data[104] != 0,
            waiting: match data[112] {
                0 => Waiting::Nothing,
                1 => Waiting::Transfer { amount, to: named },
                2 => Waiting::Settings {
                    limit: amount,
                    delay: i64::from_le_bytes(word(data, 136)),
                    recovery: named,
                },
                _ => return Err(Error::NotAVault),
            },
            ready: i64::from_le_bytes(word(data, 120)),
            id: u64::from_le_bytes(word(data, 176)),
            epoch: epoch(data),
            maker,
        })
    }

    pub fn write(&self, data: &mut [u8]) -> Result<(), Error> {
        let (data, rest) = data.split_first_chunk_mut::<FIRST_LEN>().ok_or(Error::NotAVault)?;
        // A vault with a maker takes the longer form, and only that one.
        match (&self.maker, rest.len()) {
            (None, 0) => {}
            (Some(maker), 32) => rest.copy_from_slice(maker),
            _ => return Err(Error::NotAVault),
        }
        let (kind, amount, delay, named) = match self.waiting {
            Waiting::Nothing => (0, 0, 0, [0; 32]),
            Waiting::Transfer { amount, to } => (1, amount, 0, to),
            Waiting::Settings { limit, delay, recovery } => (2, limit, delay, recovery),
        };
        data.fill(0);
        data[0] = TAG;
        data[1] = self.bump;
        data[4..8].copy_from_slice(&self.epoch.to_le_bytes());
        data[8..40].copy_from_slice(&self.owner);
        data[40..72].copy_from_slice(&self.recovery);
        data[72..80].copy_from_slice(&self.limit.to_le_bytes());
        data[80..88].copy_from_slice(&self.delay.to_le_bytes());
        data[88..96].copy_from_slice(&self.window.to_le_bytes());
        data[96..104].copy_from_slice(&self.spent.to_le_bytes());
        data[104] = self.frozen as u8;
        data[112] = kind;
        data[120..128].copy_from_slice(&self.ready.to_le_bytes());
        data[128..136].copy_from_slice(&amount.to_le_bytes());
        data[136..144].copy_from_slice(&delay.to_le_bytes());
        data[144..176].copy_from_slice(&named);
        data[176..184].copy_from_slice(&self.id.to_le_bytes());
        Ok(())
    }

    pub fn create(bump: u8, owner: Key, recovery: Key, limit: u64, delay: i64, now: i64) -> Result<Self, Error> {
        check_settings(&owner, &recovery, delay)?;
        Ok(Self {
            bump,
            owner,
            recovery,
            limit,
            delay,
            window: now,
            spent: 0,
            frozen: false,
            waiting: Waiting::Nothing,
            ready: 0,
            id: 0,
            epoch: 0,
            maker: Some(owner),
        })
    }

    fn by_owner(&self, signer: &Key) -> Result<(), Error> {
        if signer != &self.owner {
            return Err(Error::WrongSigner);
        }
        if self.frozen {
            return Err(Error::Frozen);
        }
        Ok(())
    }

    fn by_recovery(&self, signer: &Key) -> Result<(), Error> {
        if signer != &self.recovery {
            return Err(Error::WrongSigner);
        }
        Ok(())
    }

    /// Spend now, within the day's limit. `free` is what the vault holds above its rent.
    pub fn spend(&mut self, signer: &Key, amount: u64, free: u64, now: i64) -> Result<(), Error> {
        self.by_owner(signer)?;
        if amount == 0 {
            return Err(Error::BadValue);
        }
        let (window, spent) = within_day(self.limit, self.window, self.spent, amount, now)?;
        if amount > free {
            return Err(Error::NotEnough);
        }
        (self.window, self.spent) = (window, spent);
        Ok(())
    }

    fn wait(&mut self, what: Waiting, now: i64) -> Result<(), Error> {
        if self.waiting != Waiting::Nothing {
            return Err(Error::Busy);
        }
        let ready = now.checked_add(self.delay).ok_or(Error::BadValue)?;
        self.id = self.id.checked_add(1).ok_or(Error::BadValue)?;
        self.ready = ready;
        self.waiting = what;
        Ok(())
    }

    /// Ask for a transfer of any size. It can be done once it has waited.
    pub fn request_transfer(&mut self, signer: &Key, amount: u64, to: Key, now: i64) -> Result<(), Error> {
        self.by_owner(signer)?;
        if amount == 0 || to == [0; 32] {
            return Err(Error::BadValue);
        }
        self.wait(Waiting::Transfer { amount, to }, now)
    }

    /// Lowering the limit is done at once. Anything else waits: a thief must
    /// not loosen the rules, nor stretch the wait, nor swap the recovery key.
    pub fn request_settings(&mut self, signer: &Key, limit: u64, delay: i64, recovery: Key, now: i64) -> Result<(), Error> {
        self.by_owner(signer)?;
        check_settings(&self.owner, &recovery, delay)?;
        if delay == self.delay && recovery == self.recovery && limit <= self.limit {
            self.limit = limit;
            return Ok(());
        }
        self.wait(Waiting::Settings { limit, delay, recovery }, now)
    }

    /// Do what waited. Anyone may: the owner signed for it when it was asked.
    /// Returns the lamports to move to `to`.
    pub fn execute(&mut self, id: u64, to: &Key, free: u64, now: i64) -> Result<u64, Error> {
        if self.frozen {
            return Err(Error::Frozen);
        }
        if self.waiting == Waiting::Nothing || id != self.id {
            return Err(Error::NotWaiting);
        }
        if now < self.ready {
            return Err(Error::TooEarly);
        }
        let moved = match self.waiting {
            Waiting::Nothing => return Err(Error::NotWaiting),
            Waiting::Transfer { amount, to: requested } => {
                if to != &requested {
                    return Err(Error::WrongReceiver);
                }
                if amount > free {
                    return Err(Error::NotEnough);
                }
                amount
            }
            Waiting::Settings { limit, delay, recovery } => {
                self.limit = limit;
                self.delay = delay;
                self.recovery = recovery;
                0
            }
        };
        self.waiting = Waiting::Nothing;
        Ok(moved)
    }

    /// Either key can stop what waits.
    pub fn cancel(&mut self, signer: &Key, id: u64) -> Result<(), Error> {
        if signer != &self.owner && signer != &self.recovery {
            return Err(Error::WrongSigner);
        }
        if self.waiting == Waiting::Nothing || id != self.id {
            return Err(Error::NotWaiting);
        }
        self.waiting = Waiting::Nothing;
        Ok(())
    }

    /// Freezing stops all spending, and what waits with it, in the pockets too.
    pub fn freeze(&mut self, signer: &Key, frozen: bool) -> Result<(), Error> {
        self.by_recovery(signer)?;
        if frozen {
            self.waiting = Waiting::Nothing;
            self.epoch = self.epoch.wrapping_add(1);
        }
        self.frozen = frozen;
        Ok(())
    }

    /// Name a new owner, at once. What the old one asked for is dropped. What
    /// was spent today stays spent: taking over is no way round the limit.
    pub fn recover(&mut self, signer: &Key, owner: Key) -> Result<(), Error> {
        self.by_recovery(signer)?;
        check_settings(&owner, &self.recovery, self.delay)?;
        self.owner = owner;
        self.waiting = Waiting::Nothing;
        self.epoch = self.epoch.wrapping_add(1);
        self.frozen = false;
        Ok(())
    }
}

/// What waits in a pocket.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ask {
    Nothing,
    /// `to` is the receiver's wallet, not its token account.
    Transfer { amount: u64, to: Key },
    Limit { limit: u64 },
}

/// One token in a vault. Everything asked of it is asked of its vault too:
/// who the owner is, whether it is frozen, and how long to wait.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pocket {
    pub bump: u8,
    pub vault: Key,
    pub mint: Key,
    /// The vault's first owner. The vault signs for its tokens with it.
    pub maker: Key,
    /// What the owner can send at once in a window of a day, in the token's smallest units.
    pub limit: u64,
    pub window: i64,
    pub spent: u64,
    pub waiting: Ask,
    pub ready: i64,
    pub id: u64,
    /// The vault's, when what waits was asked for.
    pub epoch: u32,
}

impl Pocket {
    /// The pocket of `vault` stored in `data`.
    pub fn read(data: &[u8], vault: &Key) -> Result<Self, Error> {
        let data: &[u8; POCKET_LEN] = data.try_into().map_err(|_| Error::WrongToken)?;
        if data[0] != POCKET_TAG || &key(data, 8) != vault {
            return Err(Error::WrongToken);
        }
        let amount = u64::from_le_bytes(word(data, 144));
        Ok(Self {
            bump: data[1],
            vault: *vault,
            mint: key(data, 40),
            maker: key(data, 72),
            limit: u64::from_le_bytes(word(data, 104)),
            window: i64::from_le_bytes(word(data, 112)),
            spent: u64::from_le_bytes(word(data, 120)),
            waiting: match data[128] {
                0 => Ask::Nothing,
                1 => Ask::Transfer { amount, to: key(data, 152) },
                2 => Ask::Limit { limit: amount },
                _ => return Err(Error::WrongToken),
            },
            ready: i64::from_le_bytes(word(data, 136)),
            id: u64::from_le_bytes(word(data, 184)),
            epoch: epoch(data),
        })
    }

    pub fn write(&self, data: &mut [u8]) -> Result<(), Error> {
        let data: &mut [u8; POCKET_LEN] = data.try_into().map_err(|_| Error::WrongToken)?;
        let (kind, amount, to) = match self.waiting {
            Ask::Nothing => (0, 0, [0; 32]),
            Ask::Transfer { amount, to } => (1, amount, to),
            Ask::Limit { limit } => (2, limit, [0; 32]),
        };
        data.fill(0);
        data[0] = POCKET_TAG;
        data[1] = self.bump;
        data[4..8].copy_from_slice(&self.epoch.to_le_bytes());
        data[8..40].copy_from_slice(&self.vault);
        data[40..72].copy_from_slice(&self.mint);
        data[72..104].copy_from_slice(&self.maker);
        data[104..112].copy_from_slice(&self.limit.to_le_bytes());
        data[112..120].copy_from_slice(&self.window.to_le_bytes());
        data[120..128].copy_from_slice(&self.spent.to_le_bytes());
        data[128] = kind;
        data[136..144].copy_from_slice(&self.ready.to_le_bytes());
        data[144..152].copy_from_slice(&amount.to_le_bytes());
        data[152..184].copy_from_slice(&to);
        data[184..192].copy_from_slice(&self.id.to_le_bytes());
        Ok(())
    }

    /// Anyone may open one: it allows nothing until the vault's owner asks.
    pub fn open(bump: u8, vault: Key, mint: Key, maker: Key) -> Self {
        Self { bump, vault, mint, maker, limit: 0, window: 0, spent: 0, waiting: Ask::Nothing, ready: 0, id: 0, epoch: 0 }
    }

    /// What waits now: nothing, if the vault was frozen or taken over since.
    pub fn asked(&self, vault: &Vault) -> Ask {
        if self.epoch == vault.epoch {
            self.waiting
        } else {
            Ask::Nothing
        }
    }

    /// Send now, within the token's own limit for the day. `held` is what the vault has of it.
    pub fn spend(&mut self, vault: &Vault, signer: &Key, amount: u64, held: u64, now: i64) -> Result<(), Error> {
        vault.by_owner(signer)?;
        if amount == 0 {
            return Err(Error::BadValue);
        }
        let (window, spent) = within_day(self.limit, self.window, self.spent, amount, now)?;
        if amount > held {
            return Err(Error::NotEnough);
        }
        (self.window, self.spent) = (window, spent);
        Ok(())
    }

    fn wait(&mut self, vault: &Vault, what: Ask, now: i64) -> Result<(), Error> {
        if self.asked(vault) != Ask::Nothing {
            return Err(Error::Busy);
        }
        let ready = now.checked_add(vault.delay).ok_or(Error::BadValue)?;
        self.id = self.id.checked_add(1).ok_or(Error::BadValue)?;
        (self.ready, self.waiting, self.epoch) = (ready, what, vault.epoch);
        Ok(())
    }

    /// Ask to send any amount to a wallet. It can go once it has waited.
    pub fn request(&mut self, vault: &Vault, signer: &Key, amount: u64, to: Key, now: i64) -> Result<(), Error> {
        vault.by_owner(signer)?;
        if amount == 0 || to == [0; 32] {
            return Err(Error::BadValue);
        }
        self.wait(vault, Ask::Transfer { amount, to }, now)
    }

    /// A lower daily limit is on at once. A higher one waits.
    pub fn set_limit(&mut self, vault: &Vault, signer: &Key, limit: u64, now: i64) -> Result<(), Error> {
        vault.by_owner(signer)?;
        if limit <= self.limit {
            self.limit = limit;
            return Ok(());
        }
        self.wait(vault, Ask::Limit { limit }, now)
    }

    /// Do what waited. Anyone may: the owner signed for it when it was asked.
    /// Returns what to send and to whom, or nothing for a new limit.
    pub fn execute(&mut self, vault: &Vault, id: u64, held: u64, now: i64) -> Result<Option<(u64, Key)>, Error> {
        if vault.frozen {
            return Err(Error::Frozen);
        }
        let asked = self.asked(vault);
        if asked == Ask::Nothing || id != self.id {
            return Err(Error::NotWaiting);
        }
        if now < self.ready {
            return Err(Error::TooEarly);
        }
        let moved = match asked {
            Ask::Nothing => return Err(Error::NotWaiting),
            Ask::Transfer { amount, to } => {
                if amount > held {
                    return Err(Error::NotEnough);
                }
                Some((amount, to))
            }
            Ask::Limit { limit } => {
                self.limit = limit;
                None
            }
        };
        self.waiting = Ask::Nothing;
        Ok(moved)
    }

    /// Either of the vault's keys can stop what waits.
    pub fn cancel(&mut self, vault: &Vault, signer: &Key, id: u64) -> Result<(), Error> {
        if signer != &vault.owner && signer != &vault.recovery {
            return Err(Error::WrongSigner);
        }
        if self.asked(vault) == Ask::Nothing || id != self.id {
            return Err(Error::NotWaiting);
        }
        self.waiting = Ask::Nothing;
        Ok(())
    }

    /// A pocket like this is no different from none, so it can go and give its rent back.
    pub fn idle(&self, vault: &Vault) -> bool {
        self.limit == 0 && self.asked(vault) == Ask::Nothing
    }
}

fn check_settings(owner: &Key, recovery: &Key, delay: i64) -> Result<(), Error> {
    if owner == recovery || owner == &[0; 32] || recovery == &[0; 32] {
        return Err(Error::BadValue);
    }
    if !(MIN_DELAY..=MAX_DELAY).contains(&delay) {
        return Err(Error::BadValue);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    extern crate std;
    use std::vec::Vec;

    const OWNER: Key = [1; 32];
    const SAFE: Key = [2; 32];
    const THIEF: Key = [3; 32];
    const SHOP: Key = [4; 32];
    const ALL: u64 = u64::MAX;

    fn vault() -> Vault {
        Vault::create(255, OWNER, SAFE, 100, DAY, 1_000).unwrap()
    }

    #[test]
    fn bytes_round_trip() {
        let mut v = vault();
        let mut data = [9; LEN];
        v.write(&mut data).unwrap();
        assert_eq!(Vault::read(&data).unwrap(), v);
        v.request_settings(&OWNER, 7, 3 * DAY, THIEF, 5).unwrap();
        v.frozen = true;
        v.write(&mut data).unwrap();
        assert_eq!(Vault::read(&data).unwrap(), v);
        v.waiting = Waiting::Transfer { amount: 12, to: SHOP };
        v.write(&mut data).unwrap();
        assert_eq!(Vault::read(&data).unwrap(), v);
        assert_eq!(Vault::read(&data[..LEN - 1]), Err(Error::NotAVault));
        assert_eq!(Vault::read(&[0; LEN]), Err(Error::NotAVault));
        data[112] = 3;
        assert_eq!(Vault::read(&data), Err(Error::NotAVault));
    }

    #[test]
    fn the_limit_is_for_a_day() {
        let mut v = vault();
        v.spend(&OWNER, 60, ALL, 1_000).unwrap();
        assert_eq!(v.spend(&OWNER, 41, ALL, 2_000), Err(Error::OverLimit));
        v.spend(&OWNER, 40, ALL, 2_000).unwrap();
        assert_eq!(v.spend(&OWNER, 1, ALL, 1_000 + DAY - 1), Err(Error::OverLimit));
        v.spend(&OWNER, 100, ALL, 1_000 + DAY).unwrap();
        assert_eq!(v.spend(&OWNER, 1, ALL, 1_000 + DAY), Err(Error::OverLimit));
        assert_eq!(v.spend(&OWNER, u64::MAX, ALL, 1_000 + DAY), Err(Error::OverLimit));
        // A clock that goes back opens no new window.
        assert_eq!(v.spend(&OWNER, 1, ALL, 0), Err(Error::OverLimit));
    }

    #[test]
    fn a_refusal_changes_nothing() {
        let mut v = vault();
        let before = v;
        assert_eq!(v.spend(&OWNER, 50, 49, 1_000 + 2 * DAY), Err(Error::NotEnough));
        assert_eq!(v.spend(&THIEF, 1, ALL, 1_000), Err(Error::WrongSigner));
        assert_eq!(v.spend(&SAFE, 1, ALL, 1_000), Err(Error::WrongSigner));
        assert_eq!(v.spend(&OWNER, 0, ALL, 1_000), Err(Error::BadValue));
        assert_eq!(v.request_transfer(&SAFE, 1, SHOP, 1_000), Err(Error::WrongSigner));
        assert_eq!(v.request_transfer(&OWNER, 0, SHOP, 1_000), Err(Error::BadValue));
        assert_eq!(v.request_transfer(&OWNER, 1, [0; 32], 1_000), Err(Error::BadValue));
        assert_eq!(v.request_settings(&OWNER, 5, MIN_DELAY - 1, SAFE, 0), Err(Error::BadValue));
        assert_eq!(v.request_settings(&OWNER, 5, MAX_DELAY + 1, SAFE, 0), Err(Error::BadValue));
        assert_eq!(v.request_settings(&OWNER, 5, DAY, OWNER, 0), Err(Error::BadValue));
        assert_eq!(v.cancel(&OWNER, 0), Err(Error::NotWaiting));
        assert_eq!(v.execute(0, &SHOP, ALL, i64::MAX), Err(Error::NotWaiting));
        assert_eq!(v.freeze(&OWNER, true), Err(Error::WrongSigner));
        assert_eq!(v.recover(&OWNER, THIEF), Err(Error::WrongSigner));
        assert_eq!(v.recover(&SAFE, SAFE), Err(Error::BadValue));
        assert_eq!(v, before);
    }

    #[test]
    fn a_large_transfer_waits_and_can_be_stopped() {
        let mut v = vault();
        v.request_transfer(&OWNER, 5_000, SHOP, 1_000).unwrap();
        assert_eq!(v.request_transfer(&OWNER, 1, THIEF, 1_000), Err(Error::Busy));
        assert_eq!(v.execute(1, &SHOP, ALL, 1_000 + DAY - 1), Err(Error::TooEarly));
        assert_eq!(v.execute(1, &THIEF, ALL, 1_000 + DAY), Err(Error::WrongReceiver));
        assert_eq!(v.execute(2, &SHOP, ALL, 1_000 + DAY), Err(Error::NotWaiting));
        assert_eq!(v.execute(1, &SHOP, 4_999, 1_000 + DAY), Err(Error::NotEnough));
        assert_eq!(v.cancel(&THIEF, 1), Err(Error::WrongSigner));
        assert_eq!(v.execute(1, &SHOP, ALL, 1_000 + DAY), Ok(5_000));
        assert_eq!(v.execute(1, &SHOP, ALL, 1_000 + DAY), Err(Error::NotWaiting));
        for signer in [OWNER, SAFE] {
            v.request_transfer(&OWNER, 9, SHOP, 0).unwrap();
            v.cancel(&signer, v.id).unwrap();
            assert_eq!(v.execute(v.id, &SHOP, ALL, i64::MAX), Err(Error::NotWaiting));
        }
    }

    #[test]
    fn only_tightening_is_immediate() {
        let mut v = vault();
        v.request_settings(&OWNER, 50, DAY, SAFE, 0).unwrap();
        assert_eq!((v.limit, v.waiting), (50, Waiting::Nothing));
        for (limit, delay, recovery) in [(51, DAY, SAFE), (1, DAY - 1, SAFE), (1, DAY + 1, SAFE), (1, DAY, THIEF)] {
            let mut v = v;
            v.request_settings(&OWNER, limit, delay, recovery, 0).unwrap();
            assert_eq!((v.limit, v.delay, v.recovery), (50, DAY, SAFE));
            assert_eq!(v.execute(1, &SHOP, ALL, DAY - 1), Err(Error::TooEarly));
            assert_eq!(v.execute(1, &SHOP, ALL, DAY), Ok(0));
            assert_eq!((v.limit, v.delay, v.recovery), (limit, delay, recovery));
        }
    }

    #[test]
    fn the_recovery_key_beats_a_stolen_phone() {
        let mut v = vault();
        v.request_settings(&OWNER, ALL, MIN_DELAY, THIEF, 0).unwrap(); // the thief
        v.freeze(&SAFE, true).unwrap();
        assert_eq!(v.execute(1, &THIEF, ALL, i64::MAX), Err(Error::Frozen));
        assert_eq!(v.spend(&OWNER, 1, ALL, 0), Err(Error::Frozen));
        assert_eq!(v.request_transfer(&OWNER, 1, THIEF, 0), Err(Error::Frozen));
        v.recover(&SAFE, SHOP).unwrap();
        assert_eq!(v.spend(&OWNER, 1, ALL, 0), Err(Error::WrongSigner));
        assert_eq!(v.execute(1, &THIEF, ALL, i64::MAX), Err(Error::NotWaiting));
        v.spend(&SHOP, 100, ALL, 0).unwrap();
        // Recovering again does not refill the day.
        v.recover(&SAFE, OWNER).unwrap();
        assert_eq!(v.spend(&OWNER, 1, ALL, 0), Err(Error::OverLimit));
    }

    /// A thief with the owner's key tries everything, in any order, for weeks.
    /// The real owner looks in with the recovery key more often than the delay
    /// and stops what waits. The thief must never get more than the limits.
    #[test]
    fn a_thief_never_beats_the_limit() {
        let mut seed = 0x9E37_79B9_7F4A_7C15u64;
        let mut random = move |below: u64| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed % below
        };
        for _ in 0..4_000 {
            let mut v = Vault::create(1, OWNER, SAFE, random(200) + 1, DAY, 0).unwrap();
            let limit = v.limit;
            let (mut now, mut stolen) = (0i64, 0u64);
            let mut takings: Vec<(i64, u64)> = Vec::new();
            for step in 0..400 {
                now += random(4_000) as i64;
                let amount = random(300);
                let got = match random(7) {
                    0 | 1 => v.spend(&OWNER, amount, ALL, now).map(|_| amount),
                    2 => v.request_transfer(&OWNER, amount, THIEF, now).map(|_| 0),
                    3 => v.request_settings(&OWNER, amount * 9, MIN_DELAY + random(2 * DAY as u64) as i64, if random(2) == 0 { SAFE } else { THIEF }, now).map(|_| 0),
                    4 => v.execute(v.id, &THIEF, ALL, now),
                    5 => v.cancel(&OWNER, v.id).map(|_| 0),
                    _ => v.recover(&OWNER, THIEF).map(|_| 0),
                };
                if let Ok(amount) = got {
                    stolen += amount;
                    takings.push((now, amount));
                }
                if step % 20 == 0 {
                    let _ = v.cancel(&SAFE, v.id);
                }
                assert_eq!((v.owner, v.recovery, v.delay), (OWNER, SAFE, DAY));
                assert!(v.limit <= limit);
            }
            assert!(stolen <= limit * (now / DAY + 1) as u64);
            // Two windows can meet, so any 24 hours see at most two limits.
            for &(from, _) in &takings {
                let day: u64 = takings.iter().filter(|(t, _)| (from..from + DAY).contains(t)).map(|(_, a)| a).sum();
                assert!(day <= 2 * limit);
            }
        }
    }
}

#[cfg(test)]
mod fuzz {
    //! A million random requests against the rules, from every key, with
    //! values at the edges where bugs live. The seed is fixed, so a failure
    //! replays exactly.
    use super::*;

    const OWNER: Key = [1; 32];
    const SAFE: Key = [2; 32];

    struct Random(u64);
    impl Random {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
        fn amount(&mut self) -> u64 {
            match self.below(6) {
                0 => 0,
                1 => u64::MAX,
                2 => u64::MAX - self.below(1_000),
                3 => self.next(),
                _ => self.below(500),
            }
        }
        fn time(&mut self) -> i64 {
            match self.below(8) {
                0 => i64::MAX - self.below(1_000) as i64,
                1 => i64::MIN + self.below(1_000) as i64,
                2 => self.next() as i64,
                _ => self.below(3 * DAY as u64) as i64,
            }
        }
        fn key(&mut self) -> Key {
            [[1u8; 32], [2; 32], [3; 32], [0; 32]][self.below(4) as usize]
        }
    }

    /// One random request: which kind, who signed, the receiver named, and the outcome.
    fn step(v: &mut Vault, r: &mut Random, now: &mut i64) -> (u64, Key, Key, Result<u64, Error>) {
        *now = if r.below(3) == 0 { r.time() } else { now.saturating_add(r.below(5_000) as i64) };
        let (kind, who, to, amount, free, n) = (r.below(7), r.key(), r.key(), r.amount(), r.amount(), *now);
        let id = if r.below(4) == 0 { r.next() } else { v.id };
        let delay = r.time();
        let got = match kind {
            0 => v.spend(&who, amount, free, n).map(|_| amount),
            1 => v.request_transfer(&who, amount, to, n).map(|_| 0),
            2 => v.request_settings(&who, amount, delay, to, n).map(|_| 0),
            3 => v.execute(id, &to, free, n),
            4 => v.cancel(&who, id).map(|_| 0),
            5 => v.freeze(&who, r.below(2) == 0).map(|_| 0),
            _ => v.recover(&who, to).map(|_| 0),
        };
        (kind, who, to, got)
    }

    #[test]
    fn a_million_random_requests_keep_every_rule() {
        let mut r = Random(0x2545_F491_4F6C_DD1D);
        let mut buffer = [0u8; LEN];
        let (mut runs, mut steps) = (0, 0);
        while runs < 2_000 {
            let Ok(mut v) = Vault::create(1, OWNER, SAFE, r.amount(), MIN_DELAY + r.below(MAX_DELAY as u64) as i64, r.time()) else { continue };
            runs += 1;
            let mut now = 0;
            for _ in 0..500 {
                steps += 1;
                let before = v;
                let (kind, who, to, got) = step(&mut v, &mut r, &mut now);
                match got {
                    // Each check comes before any change.
                    Err(_) => assert_eq!(v, before, "a refused request changed the vault"),
                    Ok(moved) => {
                        // Only the owner, and only unfrozen, spends; never above the day's limit.
                        if kind == 0 {
                            assert!(who == before.owner && !before.frozen && v.spent <= v.limit);
                        }
                        // What waited goes exactly as asked, to whom it was asked for, never from a frozen vault.
                        if kind == 3 {
                            assert!(!before.frozen);
                            if let Waiting::Transfer { amount, to: asked } = before.waiting {
                                assert!(moved == amount && to == asked);
                            } else {
                                assert_eq!(moved, 0);
                            }
                        }
                        // Only the recovery key freezes and takes over.
                        if kind == 5 || kind == 6 {
                            assert_eq!(who, before.recovery);
                        }
                    }
                }
                // The two keys never become one, and the wait stays in range.
                assert_ne!(v.owner, v.recovery);
                assert!((MIN_DELAY..=MAX_DELAY).contains(&v.delay));
                // Every state survives being stored and read back.
                v.write(&mut buffer).unwrap();
                assert_eq!(Vault::read(&buffer).unwrap(), v);
            }
        }
        assert_eq!(steps, 1_000_000);
    }

    #[test]
    fn the_day_ends_to_the_second() {
        let mut v = Vault::create(1, OWNER, SAFE, 100, DAY, 1_000).unwrap();
        v.spend(&OWNER, 100, u64::MAX, 2_000).unwrap();
        let start = v.window;
        assert_eq!(v.spend(&OWNER, 1, u64::MAX, start + DAY - 1), Err(Error::OverLimit));
        assert_eq!(v.spend(&OWNER, 101, u64::MAX, start + DAY), Err(Error::OverLimit));
        v.spend(&OWNER, 100, u64::MAX, start + DAY).unwrap();
        assert_eq!((v.window, v.spent), (start + DAY, 100));
        assert_eq!(v.spend(&OWNER, 1, u64::MAX, start + 2 * DAY - 1), Err(Error::OverLimit));
        v.spend(&OWNER, 1, u64::MAX, start + 2 * DAY + 1).unwrap();
        // A clock that runs backwards opens no new window.
        assert_eq!(v.spend(&OWNER, 100, u64::MAX, i64::MIN), Err(Error::OverLimit));
    }

    #[test]
    fn a_wait_ends_to_the_second() {
        let mut v = Vault::create(1, OWNER, SAFE, 100, 3_600, 0).unwrap();
        v.request_transfer(&OWNER, 500, [9; 32], 10_000).unwrap();
        let id = v.id;
        assert_eq!(v.execute(id, &[9; 32], u64::MAX, 10_000 + 3_599), Err(Error::TooEarly));
        assert_eq!(v.execute(id, &[9; 32], u64::MAX, 10_000 + 3_600), Ok(500));
        assert_eq!(v.execute(id, &[9; 32], u64::MAX, 10_000 + 3_601), Err(Error::NotWaiting));
    }

    #[test]
    fn reading_any_bytes_is_safe() {
        let mut r = Random(0x9E37_79B9_7F4A_7C15);
        let mut data = [0u8; LEN];
        let mut back = [0u8; LEN];
        for _ in 0..200_000 {
            for b in data.iter_mut() {
                *b = r.next() as u8;
            }
            if r.below(2) == 0 {
                data[0] = TAG;
                data[112] = r.below(4) as u8;
            }
            if let Ok(v) = Vault::read(&data) {
                v.write(&mut back).unwrap();
                assert_eq!(Vault::read(&back).unwrap(), v);
            }
        }
        assert_eq!(Vault::read(&data[..LEN - 1]), Err(Error::NotAVault));
    }
}

#[cfg(test)]
mod tokens {
    use super::*;
    extern crate std;
    use std::vec::Vec;

    const OWNER: Key = [1; 32];
    const SAFE: Key = [2; 32];
    const THIEF: Key = [3; 32];
    const SHOP: Key = [4; 32];
    const HOME: Key = [5; 32];
    const MINT: Key = [6; 32];
    const ALL: u64 = u64::MAX;

    fn vault() -> Vault {
        Vault::create(255, OWNER, SAFE, 100, DAY, 0).unwrap()
    }
    fn pocket(limit: u64) -> Pocket {
        Pocket { limit, ..Pocket::open(254, HOME, MINT, OWNER) }
    }

    /// A vault made on devnet before tokens: CodCqeJMraGmSoN8Xwyna69XKHViSz4h7QkBVmSqpcp.
    const FIRST: [&str; 4] = [
        "01ff000000000000c9a041d7c2ac642ee9777ec2bd47ba2d76504007af5b0ea961e57a3cb5a3c02c9ee7cd95ca2d",
        "361fbe4aea9318d072a51a7887d4d4842c24faec060a7099f8b0404b4c00000000003c000000000000004d65296b",
        "00000000c0c62d0000000000000000000000000000000000000000009265296b0000000000000000000000000000",
        "00000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000",
    ];

    #[test]
    fn the_first_vaults_read_the_same_and_keep_their_size() {
        let text = FIRST.concat();
        let bytes: Vec<u8> = (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap()).collect();
        assert_eq!(bytes.len(), FIRST_LEN);
        let mut v = Vault::read(&bytes).unwrap();
        assert_eq!((v.maker, v.epoch, v.frozen, v.waiting), (None, 0, false, Waiting::Nothing));
        let mut back = [7; FIRST_LEN];
        v.write(&mut back).unwrap();
        assert_eq!(back[..], bytes[..]);
        // It works as before, and holds what is new in what was unused.
        let (owner, safe) = (v.owner, v.recovery);
        v.spend(&owner, 1, ALL, i64::MAX).unwrap();
        v.freeze(&safe, true).unwrap();
        v.recover(&safe, SHOP).unwrap();
        v.write(&mut back).unwrap();
        assert_eq!(Vault::read(&back).unwrap(), v);
        assert_eq!((v.epoch, v.owner), (2, SHOP));
        // Never written in the other's form.
        assert_eq!(v.write(&mut [0; LEN]), Err(Error::NotAVault));
        assert_eq!(vault().write(&mut back), Err(Error::NotAVault));
    }

    #[test]
    fn a_new_vault_remembers_its_first_owner() {
        let mut v = vault();
        let mut data = [0; LEN];
        v.recover(&SAFE, SHOP).unwrap();
        v.recover(&SAFE, THIEF).unwrap();
        v.write(&mut data).unwrap();
        let v = Vault::read(&data).unwrap();
        assert_eq!((v.owner, v.maker), (THIEF, Some(OWNER)));
    }

    #[test]
    fn a_pocket_round_trips_and_is_never_a_vault() {
        let (v, mut data) = (vault(), [9; POCKET_LEN]);
        let mut p = pocket(0);
        for ask in 0..3 {
            match ask {
                0 => {}
                1 => p.request(&v, &OWNER, 12, SHOP, 5).unwrap(),
                _ => {
                    p.cancel(&v, &OWNER, p.id).unwrap();
                    p.set_limit(&v, &OWNER, 90, 5).unwrap();
                }
            }
            p.write(&mut data).unwrap();
            assert_eq!(Pocket::read(&data, &HOME).unwrap(), p);
        }
        assert_eq!(Pocket::read(&data, &SHOP), Err(Error::WrongToken));
        assert_eq!(Pocket::read(&data[1..], &HOME), Err(Error::WrongToken));
        assert_eq!(Pocket::read(&[0; POCKET_LEN], &HOME), Err(Error::WrongToken));
        assert_eq!(p.write(&mut [0; LEN]), Err(Error::WrongToken));
        assert_eq!(Vault::read(&data), Err(Error::NotAVault));
        for (at, bad) in [(128, 3), (0, TAG), (0, 0)] {
            let mut data = data;
            data[at] = bad;
            assert_eq!(Pocket::read(&data, &HOME), Err(Error::WrongToken));
        }
        let mut bytes = [0; LEN];
        v.write(&mut bytes).unwrap();
        assert_eq!(Pocket::read(&bytes, &HOME), Err(Error::WrongToken));
        assert_eq!(Pocket::read(&bytes[..POCKET_LEN], &HOME), Err(Error::WrongToken));
    }

    #[test]
    fn a_new_pocket_lets_nothing_out_at_once() {
        let (v, mut p) = (vault(), pocket(0));
        assert!(p.idle(&v) && !pocket(1).idle(&v));
        assert_eq!(p.spend(&v, &OWNER, 1, ALL, 5 * DAY), Err(Error::OverLimit));
        p.request(&v, &OWNER, 500, SHOP, 0).unwrap();
        assert!(!p.idle(&v));
        assert_eq!(p.request(&v, &OWNER, 1, THIEF, 0), Err(Error::Busy));
        assert_eq!(p.set_limit(&v, &OWNER, 1, 0), Err(Error::Busy));
        assert_eq!(p.execute(&v, 1, ALL, DAY - 1), Err(Error::TooEarly));
        assert_eq!(p.execute(&v, 2, ALL, DAY), Err(Error::NotWaiting));
        assert_eq!(p.execute(&v, 1, 499, DAY), Err(Error::NotEnough));
        assert_eq!(p.execute(&v, 1, 500, DAY), Ok(Some((500, SHOP))));
        assert_eq!(p.execute(&v, 1, 500, DAY), Err(Error::NotWaiting));
        assert!(p.idle(&v));
    }

    #[test]
    fn a_token_has_a_day_of_its_own() {
        let (mut v, mut p) = (vault(), pocket(100));
        v.spend(&OWNER, 100, ALL, 1_000).unwrap(); // SOL: its limit is used up, the token's isn't.
        p.spend(&v, &OWNER, 60, ALL, 100_000).unwrap();
        assert_eq!(p.spend(&v, &OWNER, 41, ALL, 100_001), Err(Error::OverLimit));
        p.spend(&v, &OWNER, 40, ALL, 100_001).unwrap();
        assert_eq!(p.spend(&v, &OWNER, 1, ALL, 100_000 + DAY - 1), Err(Error::OverLimit));
        assert_eq!(p.spend(&v, &OWNER, 1, ALL, i64::MIN), Err(Error::OverLimit));
        p.spend(&v, &OWNER, 100, ALL, 100_000 + DAY).unwrap();
        // Another token is another pocket.
        let mut other = Pocket { limit: 7, ..Pocket::open(254, HOME, SHOP, OWNER) };
        other.spend(&v, &OWNER, 7, ALL, 100_000 + DAY).unwrap();
        assert_eq!(other.spend(&v, &OWNER, 1, ALL, 100_000 + DAY), Err(Error::OverLimit));
    }

    #[test]
    fn a_refusal_changes_nothing() {
        let (v, mut p) = (vault(), pocket(100));
        let before = p;
        for who in [SAFE, THIEF, [0; 32]] {
            assert_eq!(p.spend(&v, &who, 1, ALL, DAY), Err(Error::WrongSigner));
            assert_eq!(p.request(&v, &who, 1, SHOP, DAY), Err(Error::WrongSigner));
            assert_eq!(p.set_limit(&v, &who, 0, DAY), Err(Error::WrongSigner));
        }
        assert_eq!(p.spend(&v, &OWNER, 0, ALL, DAY), Err(Error::BadValue));
        assert_eq!(p.spend(&v, &OWNER, 50, 49, DAY), Err(Error::NotEnough));
        assert_eq!(p.spend(&v, &OWNER, ALL, ALL, DAY), Err(Error::OverLimit));
        assert_eq!(p.request(&v, &OWNER, 0, SHOP, DAY), Err(Error::BadValue));
        assert_eq!(p.request(&v, &OWNER, 1, [0; 32], DAY), Err(Error::BadValue));
        assert_eq!(p.request(&v, &OWNER, 1, SHOP, i64::MAX), Err(Error::BadValue));
        assert_eq!(p.execute(&v, 0, ALL, i64::MAX), Err(Error::NotWaiting));
        assert_eq!(p.cancel(&v, &OWNER, 0), Err(Error::NotWaiting));
        assert_eq!(p, before);
    }

    #[test]
    fn only_a_lower_limit_is_immediate() {
        let (v, mut p) = (vault(), pocket(100));
        p.set_limit(&v, &OWNER, 40, 0).unwrap();
        assert_eq!((p.limit, p.waiting), (40, Ask::Nothing));
        p.set_limit(&v, &OWNER, 41, 0).unwrap();
        assert_eq!(p.limit, 40);
        // Lowering it meanwhile is still immediate, and the higher one still waits.
        p.set_limit(&v, &OWNER, 10, 0).unwrap();
        assert_eq!((p.limit, p.waiting), (10, Ask::Limit { limit: 41 }));
        assert_eq!(p.execute(&v, 1, 0, DAY - 1), Err(Error::TooEarly));
        assert_eq!(p.execute(&v, 1, 0, DAY), Ok(None));
        assert_eq!((p.limit, p.waiting), (41, Ask::Nothing));
    }

    #[test]
    fn freezing_or_taking_over_voids_what_waits_in_every_pocket() {
        for takeover in [false, true] {
            let mut v = vault();
            let mut pockets = [pocket(100), pocket(0)];
            pockets[0].request(&v, &OWNER, 9_000, THIEF, 0).unwrap();
            pockets[1].set_limit(&v, &OWNER, ALL, 0).unwrap();
            if takeover {
                v.recover(&SAFE, SHOP).unwrap();
            } else {
                v.freeze(&SAFE, true).unwrap();
                for p in &mut pockets {
                    assert_eq!(p.execute(&v, 1, ALL, i64::MAX), Err(Error::Frozen));
                    assert_eq!(p.spend(&v, &OWNER, 1, ALL, 0), Err(Error::Frozen));
                    assert_eq!(p.request(&v, &OWNER, 1, THIEF, 0), Err(Error::Frozen));
                    assert_eq!(p.set_limit(&v, &OWNER, 0, 0), Err(Error::Frozen));
                }
                v.freeze(&SAFE, false).unwrap();
            }
            let owner = v.owner;
            for p in &mut pockets {
                assert_eq!(p.asked(&v), Ask::Nothing);
                assert_eq!(p.execute(&v, 1, ALL, i64::MAX), Err(Error::NotWaiting));
                assert_eq!(p.cancel(&v, &SAFE, 1), Err(Error::NotWaiting));
                // And the slot is free again, under a new number.
                p.request(&v, &owner, 5, SHOP, 0).unwrap();
                assert_eq!(p.execute(&v, 1, ALL, i64::MAX), Err(Error::NotWaiting));
                assert_eq!(p.execute(&v, 2, ALL, DAY), Ok(Some((5, SHOP))));
            }
            if takeover {
                assert_eq!(pockets[0].spend(&v, &OWNER, 1, ALL, DAY), Err(Error::WrongSigner));
                assert_eq!(pockets[0].limit, 100);
            }
        }
    }

    #[test]
    fn either_key_stops_what_waits() {
        let (v, mut p) = (vault(), pocket(0));
        for who in [OWNER, SAFE] {
            p.request(&v, &OWNER, 9, SHOP, 0).unwrap();
            assert_eq!(p.cancel(&v, &THIEF, p.id), Err(Error::WrongSigner));
            assert_eq!(p.cancel(&v, &who, p.id - 1), Err(Error::NotWaiting));
            p.cancel(&v, &who, p.id).unwrap();
            assert_eq!(p.execute(&v, p.id, ALL, i64::MAX), Err(Error::NotWaiting));
        }
    }

    struct Random(u64);
    impl Random {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
        fn amount(&mut self) -> u64 {
            match self.below(6) {
                0 => 0,
                1 => u64::MAX - self.below(2),
                2 => self.next(),
                _ => self.below(500),
            }
        }
        fn key(&mut self) -> Key {
            [OWNER, SAFE, THIEF, SHOP, [0; 32]][self.below(5) as usize]
        }
    }

    /// The thief has the owner's key, and tries everything on the vault and on
    /// the token, in any order, for weeks. The owner looks in with the recovery
    /// key more often than the delay and stops what waits.
    #[test]
    fn a_thief_never_beats_a_tokens_limit() {
        let mut r = Random(0x9E37_79B9_7F4A_7C15);
        for _ in 0..4_000 {
            let limit = r.below(200);
            let (mut v, mut p) = (vault(), pocket(limit));
            let (mut now, mut stolen) = (0i64, 0u64);
            let mut takings: Vec<(i64, u64)> = Vec::new();
            for step in 0..400 {
                now += r.below(4_000) as i64;
                let amount = r.below(300);
                let got = match r.below(9) {
                    0 | 1 => p.spend(&v, &OWNER, amount, ALL, now).map(|_| amount),
                    2 => p.request(&v, &OWNER, amount, THIEF, now).map(|_| 0),
                    3 => p.set_limit(&v, &OWNER, limit + amount, now).map(|_| 0),
                    4 => p.execute(&v, p.id, ALL, now).map(|sent| sent.map_or(0, |(amount, _)| amount)),
                    5 => p.cancel(&v, &OWNER, p.id).map(|_| 0),
                    6 => v.request_settings(&OWNER, amount, MIN_DELAY, if r.below(2) == 0 { SAFE } else { THIEF }, now).map(|_| 0),
                    7 => v.execute(v.id, &THIEF, ALL, now).map(|_| 0),
                    _ => v.freeze(&OWNER, false).or(v.recover(&OWNER, THIEF)).map(|_| 0),
                };
                if let Ok(amount) = got {
                    stolen += amount;
                    takings.push((now, amount));
                }
                if step % 20 == 0 {
                    let _ = v.cancel(&SAFE, v.id);
                    let _ = p.cancel(&v, &SAFE, p.id);
                }
                assert_eq!((v.owner, v.recovery, v.delay), (OWNER, SAFE, DAY));
                assert!(p.limit <= limit);
            }
            assert!(stolen <= limit * (now / DAY + 1) as u64);
            for &(from, _) in &takings {
                let day: u64 = takings.iter().filter(|(t, _)| (from..from + DAY).contains(t)).map(|(_, a)| a).sum();
                assert!(day <= 2 * limit);
            }
        }
    }

    /// A vault and two of its pockets, against a plain record of what was asked:
    /// nothing leaves that its owner didn't ask for, in that amount, to that
    /// wallet, that long before, with no freeze or takeover in between.
    #[test]
    fn a_million_random_requests_keep_every_rule() {
        let mut r = Random(0x2545_F491_4F6C_DD1D);
        let (mut steps, mut sent, mut raised, mut voided) = (0, 0, 0, 0);
        let mut bytes = [0u8; POCKET_LEN];
        for _ in 0..2_000 {
            let delay = MIN_DELAY + r.below(3 * DAY as u64) as i64;
            let mut v = Vault::create(1, OWNER, SAFE, r.amount(), delay, 0).unwrap();
            let mut pockets = [pocket(r.amount()), pocket(0)];
            let mut asked: [Option<(Ask, i64)>; 2] = [None; 2];
            let mut now = 0i64;
            for _ in 0..500 {
                steps += 1;
                now = now.saturating_add(match r.below(5) {
                    0 => r.below(4 * DAY as u64) as i64,
                    1 => -(r.below(5_000) as i64),
                    _ => r.below(5_000) as i64,
                });
                let (who, to, amount, has) = (r.key(), r.key(), r.amount(), r.amount());
                let who = if r.below(2) == 0 { v.owner } else { who };
                if r.below(12) == 0 {
                    // Something happens to the vault itself.
                    let before = v;
                    let _ = match r.below(4) {
                        0 => v.freeze(&who, r.below(2) == 0),
                        1 => v.freeze(&SAFE, false),
                        2 => v.recover(&who, to),
                        _ => v.request_settings(&who, amount, MIN_DELAY + r.below(DAY as u64) as i64, before.recovery, now),
                    };
                    if v.epoch != before.epoch {
                        assert!(who == before.recovery && (v.frozen || v.owner == to));
                        voided += asked.iter().flatten().count();
                        asked = [None; 2];
                    }
                    continue;
                }
                let n = r.below(2) as usize;
                let (before, other) = (pockets[n], pockets[1 - n]);
                let p = &mut pockets[n];
                let id = if r.below(6) == 0 { r.next() } else { before.id };
                match r.below(5) {
                    0 => {
                        if p.spend(&v, &who, amount, has, now).is_ok() {
                            assert!(who == v.owner && !v.frozen && amount > 0 && amount <= has);
                            assert!(p.spent <= p.limit && p.spent >= amount);
                            assert_eq!((p.limit, p.waiting, p.id), (before.limit, before.waiting, before.id));
                        } else {
                            assert_eq!(*p, before);
                        }
                    }
                    1 => {
                        if p.request(&v, &who, amount, to, now).is_ok() {
                            assert!(who == v.owner && !v.frozen && asked[n].is_none() && p.id == before.id + 1);
                            asked[n] = Some((Ask::Transfer { amount, to }, now + v.delay));
                        } else {
                            assert_eq!(*p, before);
                        }
                    }
                    2 => {
                        if p.set_limit(&v, &who, amount, now).is_ok() {
                            assert!(who == v.owner && !v.frozen);
                            if amount <= before.limit {
                                assert_eq!((p.limit, p.waiting), (amount, before.waiting));
                            } else {
                                assert!(asked[n].is_none() && p.limit == before.limit);
                                asked[n] = Some((Ask::Limit { limit: amount }, now + v.delay));
                            }
                        } else {
                            assert_eq!(*p, before);
                        }
                    }
                    3 => {
                        if let Ok(moved) = p.execute(&v, id, has, now) {
                            let (what, ready) = asked[n].take().expect("nothing was asked");
                            assert!(!v.frozen && now >= ready && id == before.id);
                            match (what, moved) {
                                (Ask::Transfer { amount, to }, Some(out)) => {
                                    assert_eq!(out, (amount, to));
                                    assert!(amount <= has && p.limit == before.limit);
                                    sent += 1;
                                }
                                (Ask::Limit { limit }, None) => {
                                    assert_eq!(p.limit, limit);
                                    raised += 1;
                                }
                                _ => panic!("{what:?} became {moved:?}"),
                            }
                        } else {
                            assert_eq!(*p, before);
                        }
                    }
                    _ => {
                        if p.cancel(&v, &who, id).is_ok() {
                            assert!((who == v.owner || who == v.recovery) && asked[n].take().is_some());
                            assert_eq!(p.limit, before.limit);
                        } else {
                            assert_eq!(*p, before);
                        }
                    }
                }
                let p = pockets[n];
                assert_eq!(p.asked(&v), asked[n].map_or(Ask::Nothing, |(what, _)| what));
                assert_eq!(pockets[1 - n], other, "a request changed another token's pocket");
                p.write(&mut bytes).unwrap();
                assert_eq!(Pocket::read(&bytes, &HOME).unwrap(), p);
            }
        }
        assert_eq!(steps, 1_000_000);
        // It got far enough to mean something.
        assert!(sent > 1_000 && raised > 1_000 && voided > 1_000, "{sent} {raised} {voided}");
    }

    #[test]
    fn reading_any_bytes_is_safe() {
        let mut r = Random(0xD1B5_4A32_D192_ED03);
        let mut data = [0u8; LEN];
        let mut back = [0u8; LEN];
        for _ in 0..200_000 {
            for b in data.iter_mut() {
                *b = r.next() as u8;
            }
            if r.below(2) == 0 {
                (data[0], data[112], data[128]) = (r.below(3) as u8, r.below(4) as u8, r.below(4) as u8);
                data[8..40].copy_from_slice(&HOME);
            }
            for len in [FIRST_LEN, POCKET_LEN, LEN, r.below(LEN as u64) as usize] {
                let vault = Vault::read(&data[..len]);
                let pocket = Pocket::read(&data[..len], &HOME);
                assert!(vault.is_err() || pocket.is_err(), "no bytes are both");
                if let Ok(v) = vault {
                    v.write(&mut back[..len]).unwrap();
                    assert_eq!(Vault::read(&back[..len]).unwrap(), v);
                }
                if let Ok(p) = pocket {
                    p.write(&mut back[..len]).unwrap();
                    assert_eq!(Pocket::read(&back[..len], &HOME).unwrap(), p);
                }
            }
        }
    }
}
