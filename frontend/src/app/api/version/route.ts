// Азыркы deploy'дун версиясы — колдонмо эски версияда калганын билиш үчүн
export const dynamic = 'force-static';

export function GET() {
  return Response.json(
    { version: process.env.NEXT_PUBLIC_BUILD_ID || 'dev' },
    { headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' } },
  );
}
