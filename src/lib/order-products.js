// ----------------------------------------------------------------------
// Messenger-ээр зарах бүтээгдэхүүнүүд (Telegram ботын товчнууд эндээс үүснэ).
// Үнэ, хоног өөрчлөх эсвэл шинэ багц нэмэхдээ зөвхөн энэ файлыг засна.
//
//   id    — ботын команд/товчны нэр (латин жижиг үсэг): /month гэх мэт
//   name  — үйлчлүүлэгчид харагдах нэр
//   price — төгрөг
//   days  — багц бол хэдэн хоног (хугацаа идэвхтэй бол дээр нь нэмэгдэнэ)
// ----------------------------------------------------------------------

export const PLAN_PRODUCTS = [
  { id: 'month', name: '1 сарын эрх', price: 15000, days: 30 },
  // { id: 'week', name: '7 хоногийн эрх', price: 5000, days: 7 },
  // { id: 'year', name: '1 жилийн эрх', price: 99000, days: 365 },
];

// Нэг кино (киноны id = сайтын хаяг: /drama/<id>)
export const MOVIE_PRICE = 3000;

// Ашиглаагүй claim холбоос хэдэн хоногийн дараа дуусах
export const CLAIM_DAYS = 30;

// Төлөөгүй захиалга хэдэн цагийн дараа "expired" болох
export const ORDER_EXPIRE_HOURS = 24;

export const SITE_URL = 'https://444ulaanbaatar.com';

export const planProduct = (id) => PLAN_PRODUCTS.find((p) => p.id === String(id || '').toLowerCase());
