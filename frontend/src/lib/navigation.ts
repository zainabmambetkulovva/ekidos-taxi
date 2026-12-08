/**
 * "Навигация" баскычы — Google Maps'ти НАВИГАЦИЯ режиминде ачат (кайсы жакка бурулуу керек — үн менен айтат).
 * Координата болсо — ошол чекитке; болбосо — диспетчер жазган дарек боюнча (Токтогул шаарында).
 * Телефондо Google Maps орнотулган болсо — түз колдонмодо ачылат.
 */
export function openNavigation(order: { pickupLat?: number | null; pickupLng?: number | null; pickupAddress?: string | null }) {
  let destination: string;
  if (order.pickupLat && order.pickupLng) {
    destination = `${order.pickupLat},${order.pickupLng}`;
  } else {
    const address = (order.pickupAddress || '').trim();
    destination = /токтогул/i.test(address) ? `${address}, Кыргызстан` : `${address}, Токтогул, Кыргызстан`;
  }
  const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving&dir_action=navigate`;
  window.open(url, '_blank');
}
