import type { Beklenti, GosterimTanimi, Hedef } from '../../ortak/gosterim/tipler.ts';

// Planlamacının günlük işi: yeni emre planda yer bulmak, sonra planı canlıya almak.
const SATIR = '[data-ps-satir="e:404"]', DURUM = `${SATIR} [data-sutun="durum"]`, BITIS = `${SATIR} [data-sutun="bitis"]`;
const KAPI = '.ypn-kapi > button', SERIT = '.ypn', KARAR = '.ypn-karar';
const durum = (icerir: string): Beklenti => ({ secici: DURUM, icerir });
const kapi = (icerir: string): Beklenti => ({ secici: KAPI, icerir });
// Telefonda düğmenin adı gizlidir, yalnız simgesi görünür: yeriyle aranır.
const PLAN: Hedef = { secici: '.tc-pyq-planla > button' };

export const gosterimler: readonly GosterimTanimi[] = [
  {
    ad: 'planlama',
    yol: '/plan',
    islemler: ['plan.yaz', 'plan.canliya-al'],
    baslik: 'Yeni işi plana alma',
    bitis: 'Yeni iş plana girdi ve plan canlıda. Atölye artık bu planı görür.',
    gercekUyari: [],
    hazir: [kapi('Canl'), { secici: SATIR, icerir: 'UE-ORN-404' }],
    bolumler: [
      {
        baslik: 'Yeni işe yer bul',
        adimlar: [
          { metin: 'Yeni gelen iş Plansız görünür: henüz tezgâhı ve saati yok.', bak: [{ secici: SATIR }], hedef: { secici: DURUM } },
          { metin: 'Üstteki Plan menüsünü açın (oynat simgeli düğme).', hedef: PLAN, eylem: 'dokun', sonuc: [{ secici: '[role="menu"]', icerir: 'Plansızları yerleştir' }] },
          { metin: 'Plansızları yerleştir’e dokunun. Planda olan işlerin sırası korunur, saatleri kayabilir.', hedef: { dugme: 'Plansızları yerleştir' }, eylem: 'dokun', sonuc: [durum('Zamanında'), kapi('Canlıya al')] },
          { metin: 'Sistem boş tezgâhı ve saati buldu. İş teslim gününe yetişiyor.', bak: [{ secici: SATIR }], hedef: { secici: DURUM } },
          { metin: 'Ne zaman biteceği Plan bitiş’te yazar.', hedef: { secici: BITIS } },
        ],
        son: [durum('Zamanında'), kapi('Canlıya al')],
      },
      {
        baslik: 'Planı canlıya al',
        adimlar: [
          { metin: 'Değişikliği şimdilik yalnız siz görürsünüz. Atölye için Canlıya al’a dokunun.', hedef: { secici: KAPI }, eylem: 'dokun', sonuc: [{ secici: '.ypn-alt', icerir: 'UE-ORN-404' }] },
          { metin: 'Açmak hiçbir şey göndermez. Önce hangi işlerin değiştiğini okuyun.', hedef: { secici: '.ypn-alt' } },
          { metin: 'Değişen iş ve geciken sipariş sayısı burada. Altta Önce çözün yazıyorsa önce onu çözün.', hedef: { secici: '.ypn-ozet' } },
          { metin: 'Doğruysa Canlıya al’a dokunun. Onay gerekiyorsa Onaya gönder’i kullanın.', hedef: { secici: `${KARAR} .tc-dugme-birincil` }, eylem: 'dokun', sonuc: [kapi('sürüm 8'), { secici: `${SERIT} .ypn-sonuc`, icerir: 'Plan canlıda' }] },
          { metin: 'Plan canlıda. Tezgâh kuyrukları ve operatör ekranı bu planı gösterir.', hedef: { secici: '.ypn-sonuc' } },
        ],
        son: [kapi('sürüm 8')],
      },
    ],
  },
];
