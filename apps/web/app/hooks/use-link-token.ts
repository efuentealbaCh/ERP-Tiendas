import { useRouterState } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

/**
 * El token de un enlace de correo (`…#token=…`). Va en el fragmento, que el
 * navegador no envía al servidor.
 *
 * @returns `undefined` mientras no se leyó (el servidor no ve el fragmento) y
 *   `null` si el enlace no trae token.
 */
export function useLinkToken(): string | null | undefined {
  const hash = useRouterState({ select: (state) => state.location.hash });
  const [token, setToken] = useState<string | null>();
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    setToken(params.get('token') || null);
  }, [hash]);
  return token;
}
