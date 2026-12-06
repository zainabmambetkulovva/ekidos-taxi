/**
 * "Навигация" баскычы — 2ГИСти заказдын дареги менен ачат.
 * Координата болсо — ошол чекитке маршрут; болбосо — дарек боюнча издөө (Токтогул шаарында).
 * Телефондо 2ГИС орнотулган болсо, шилтеме түз колдонмодо ачылат.
 */
export function open2gis(order: { pickupLat?: number | null; pickupLng?: number | null; pickupAddress?: string | null }) {
  let url: string;
  if (order.pickupLat && order.pickupLng) {
    url = `https://2gis.kg/directions/points/%7C${order.pickupLng}%2C${order.pickupLat}`;
  } else {
    const address = (order.pickupAddress || '').trim();
    const query = /токтогул/i.test(address) ? address : `Токтогул, ${address}`;
    url = `https://2gis.kg/search/${encodeURIComponent(query)}`;
  }
  window.open(url, '_blank');
}
