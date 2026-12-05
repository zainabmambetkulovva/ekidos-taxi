import { readFileSync } from 'fs';
import { join } from 'path';

// /sw.js — service worker. Build учурунда бир жолу түзүлөт: ар бир deploy'дун өз версиясы болот,
// ошондуктан браузер жаңы версияны таап, телефондогу колдонмону өзү жаңыртат.
export const dynamic = 'force-static';

export function GET() {
  const version = process.env.NEXT_PUBLIC_BUILD_ID || 'dev';
  const source = readFileSync(join(process.cwd(), 'sw-template.js'), 'utf8').replace(/__EKIDOS_VERSION__/g, version);
  return new Response(source, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
