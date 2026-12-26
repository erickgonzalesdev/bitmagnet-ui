export declare const tokenNames: readonly string[];
export declare const lightTokens: Record<string, string>;
export declare const darkTokens: Record<string, string>;
export declare const tailwindPreset: {
  theme: { extend: { colors: Record<string, string>; borderRadius: Record<string, string> } };
};
declare const preset: typeof tailwindPreset;
export default preset;
