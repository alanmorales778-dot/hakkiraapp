import './globals.css';
import WebVitals from './web-vitals';
import FieldLabels from './field-labels';

// Las fuentes se cargan desde el navegador (no en el build): el build de Vercel
// no siempre puede descargar Google Fonts y eso hacía fallar el deploy.
// Se piden sin bloquear el dibujo de la página (el texto aparece al instante con la fuente del sistema
// y cambia cuando llega la tipografía, display=swap). La de la marca (Bricolage) y la mono del ejemplo
// de la landing se piden recortadas a las pocas letras que usan.
const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@600;700;800&display=swap';
const BRAND_TEXT = encodeURIComponent('hakıra$/c-tunegoHAKIR');
const FONTS_BRAND = `https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=JetBrains+Mono:wght@500&text=${BRAND_TEXT}&display=swap`;
const LOAD_FONTS = `[${JSON.stringify(FONTS)},${JSON.stringify(FONTS_BRAND)}].forEach(function(h){var l=document.createElement('link');l.rel='stylesheet';l.href=h;document.head.appendChild(l);});`;

export const metadata = {
  title: 'HakkiraApp — Pedidos, turnos, señas y costos para negocios por encargo',
  description: 'Link de pedidos y turnos con cupos por día, señas automáticas con Mercado Pago, costos que se actualizan desde tu Excel o Google Drive y bot de WhatsApp.',
  applicationName: 'HakkiraApp',
  appleWebApp: { capable: true, title: 'HakkiraApp', statusBarStyle: 'default' },
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/apple-touch-icon.png' },
  formatDetection: { telephone: false },
};

export const viewport = { themeColor: '#fafaf9' };

export default function RootLayout({ children }) {
  return (
    <html lang="es-AR">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <script dangerouslySetInnerHTML={{ __html: LOAD_FONTS }} />
        <noscript>
          <link rel="stylesheet" href={FONTS} />
          <link rel="stylesheet" href={FONTS_BRAND} />
        </noscript>
      </head>
      <body>
        <WebVitals />
        <FieldLabels />
        {children}
      </body>
    </html>
  );
}
