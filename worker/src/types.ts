export interface Env {
  APP_PASSPHRASE: string;
  SIGNING_KEY: string;
  PO_TOKEN?: string;
  YT_OAUTH?: string;
  ASSETS?: Fetcher;
  CLIENT_HEALTH?: KVNamespace;
}

export interface AppVariables {
  oauthEnabled: boolean;
}

export interface AppBindings {
  Bindings: Env;
  Variables: AppVariables;
}
