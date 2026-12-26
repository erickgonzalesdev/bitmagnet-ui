export { darkTokens, lightTokens, tailwindPreset, tokenNames } from "@bitmagnet/config/tailwind-preset";
export type TokenName = keyof typeof import("@bitmagnet/config/tailwind-preset").lightTokens;
