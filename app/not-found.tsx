import { Mark } from "@/components/mark";
import { Btn } from "@/components/ui";
export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-5 text-center">
      <Mark size={72} />
      <h1 className="mt-6 font-display text-2xl font-semibold">There&apos;s nothing here</h1>
      <p className="mb-7 mt-2 text-silver">This page doesn&apos;t exist, or it moved.</p>
      <Btn href="/">Go to wallet</Btn>
    </main>
  );
}
