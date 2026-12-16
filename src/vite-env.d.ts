/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 匿名 GitHub API 根地址；默认 https://api.github.com，代理模式填 https://<worker>/gh */
  readonly VITE_GITHUB_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
