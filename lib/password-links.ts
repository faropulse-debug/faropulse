/** Lo que se le muestra a quien abre el enlace. El correo no sale del servidor. */
export type PasswordLinkInfo = { estado: 'usada' | 'vencida' | 'no_existe' } | { estado: 'vigente'; nombre: string }

/** Lo que devuelve password_link_info(). */
export type PasswordLinkRow = PasswordLinkInfo & { correo?: string }
