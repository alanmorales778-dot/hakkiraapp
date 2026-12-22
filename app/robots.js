import { appUrl } from '@/lib/env';

export default function robots() {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/app', '/admin', '/api/', '/cocina', '/cal/', '/auth/', '/nueva-clave', '/c/*/pedido/', '/c/*/suscripcion/'] },
    sitemap: `${appUrl()}/sitemap.xml`,
  };
}
