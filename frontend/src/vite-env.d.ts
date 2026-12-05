/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OPENBOUNTY_ADDRESS?: string;
  readonly VITE_NETWORK?: string;
  readonly VITE_WALLET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
