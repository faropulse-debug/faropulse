/** Lo único que sabe quien solo tiene el enlace: ni el nombre ni el correo de la cuenta. */
export interface PasswordLinkInfo { estado: 'usada' | 'vencida' | 'no_existe' | 'vigente' }

/** Lo que devuelve password_link_info(). El correo no sale del servidor. */
export type PasswordLinkRow = PasswordLinkInfo & { correo?: string }
