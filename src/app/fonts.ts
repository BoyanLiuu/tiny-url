import localFont from "next/font/local";

/**
 * General Sans is downloaded by `scripts/fetch-fonts.mjs` rather than
 * committed — its licence allows self-hosting but not redistribution through a
 * repository. `pnpm fonts` runs before `dev` and `build`.
 *
 * Both faces are served from this app, so no font request reaches a
 * third-party host at runtime.
 */
export const generalSans = localFont({
  src: [
    {
      path: "../assets/fonts/general-sans/GeneralSans-400.woff2",
      weight: "400",
    },
    {
      path: "../assets/fonts/general-sans/GeneralSans-500.woff2",
      weight: "500",
    },
    {
      path: "../assets/fonts/general-sans/GeneralSans-600.woff2",
      weight: "600",
    },
  ],
  variable: "--font-general-sans",
  display: "swap",
});
