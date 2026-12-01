/**
 * Contato de privacidade (encarregado/DPO, LGPD art. 41), usado nas páginas públicas de privacidade e exclusão de conta.
 * Defina EXPO_PUBLIC_EMAIL_PRIVACIDADE no build (Vercel/EAS) com o e-mail definitivo; o padrão é o do dono da plataforma.
 */
export const EMAIL_PRIVACIDADE = (process.env.EXPO_PUBLIC_EMAIL_PRIVACIDADE || 'mauriciotestesdev@gmail.com').trim();
