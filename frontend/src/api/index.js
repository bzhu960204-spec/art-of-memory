// '#api-impl' is aliased in vite.config.js: ./remote (HTTP backend) by default, ./local (on-device SQLite) in the mobile build
export { api, onApiError } from '#api-impl'
