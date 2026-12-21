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

pub type Key = [u8; 32];

pub const LEN: usize = 184;
pub const DAY: i64 = 86_400;
pub const MIN_DELAY: i64 = 60;
pub const MAX_DELAY: i64 = 30 * DAY;

const TAG: u8 = 1;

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
    /// More than the vault holds above its rent.
    NotEnough = 9,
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
}

fn word(data: &[u8; LEN], at: usize) -> [u8; 8] {
    let mut bytes = [0; 8];
    bytes.copy_from_slice(&data[at..at + 8]);
    bytes
}
fn key(data: &[u8; LEN], at: usize) -> Key {
    let mut bytes = [0; 32];
    bytes.copy_from_slice(&data[at..at + 32]);
    bytes
}

impl Vault {
    pub fn read(data: &[u8]) -> Result<Self, Error> {
        let data: &[u8; LEN] = data.try_into().map_err(|_| Error::NotAVault)?;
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
        })
    }

    pub fn write(&self, data: &mut [u8]) -> Result<(), Error> {
        let data: &mut [u8; LEN] = data.try_into().map_err(|_| Error::NotAVault)?;
        let (kind, amount, delay, named) = match self.waiting {
            Waiting::Nothing => (0, 0, 0, [0; 32]),
            Waiting::Transfer { amount, to } => (1, amount, 0, to),
            Waiting::Settings { limit, delay, recovery } => (2, limit, delay, recovery),
        };
        data.fill(0);
        data[0] = TAG;
        data[1] = self.bump;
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
        let over = now.saturating_sub(self.window) >= DAY;
        let spent = if over { 0 } else { self.spent };
        let after = spent.checked_add(amount).ok_or(Error::OverLimit)?;
        if after > self.limit {
            return Err(Error::OverLimit);
        }
        if amount > free {
            return Err(Error::NotEnough);
        }
        if over {
            self.window = now;
        }
        self.spent = after;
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
        if amount == 0 {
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

    /// Freezing stops all spending, and what waits with it.
    pub fn freeze(&mut self, signer: &Key, frozen: bool) -> Result<(), Error> {
        self.by_recovery(signer)?;
        if frozen {
            self.waiting = Waiting::Nothing;
        }
        self.frozen = frozen;
        Ok(())
    }

    /// Name a new owner, at once. What the old one asked for is dropped, and
    /// the new one starts with a spent window: taking over is no way round the
    /// limit.
    pub fn recover(&mut self, signer: &Key, owner: Key) -> Result<(), Error> {
        self.by_recovery(signer)?;
        check_settings(&owner, &self.recovery, self.delay)?;
        self.owner = owner;
        self.waiting = Waiting::Nothing;
        self.frozen = false;
        Ok(())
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
