"use client";
import { Faucet } from "@/components/faucet";
import { Gate } from "@/components/gate";
import { Row, Section } from "@/components/settings";
import { Screen } from "@/components/ui";
export default function Page() {
  return <Gate>{(wallet) => (
    <Screen title="Explore">
      <Faucet address={wallet.address} />
      <Section title="Put your SOL to work">
        <Row icon="stake" label="Stake SOL" note="Earn by lending it to a validator" href="/stake" />
        <Row icon="vault" label="Vault" note="A daily limit, and a way back if your phone is stolen" href="/vault" />
      </Section>
      <Section title="Apps">
        <Row icon="link" label="Demo app" note="Try connecting Talon to a site" href="/try" />
        <Row icon="globe" label="Talon on every site" note="Browser extension, for computers" href="/extension" />
        <Row icon="pen" label="Add Talon to your app" note="One line of code" href="/apps" />
      </Section>
      <Section title="Learn">
        <Row icon="shield" label="How quantum-safe is this?" href="/settings/quantum" />
        <Row icon="info" label="About Talon" href="/about" />
      </Section>
    </Screen>
  )}</Gate>;
}
