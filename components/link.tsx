import NextLink from "next/link";
/**
 * A link between screens. No screen has data of its own to wait for, so the
 * ones in sight are fetched ahead whole, and open the moment they're tapped.
 */
export const Link = (p: React.ComponentProps<typeof NextLink>) => <NextLink prefetch {...p} />;
