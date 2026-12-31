// Yeni araç ya da aracı düzenleme: tür, kapasite, müsaitlik aralığı ve maliyet oranları (boşsa türün örnek değeri).
import { useState } from 'react';
import type { Arac, AracGovdesi, AraclarCevabi, AracTuru } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, FormKarti, FormPenceresi, Girdi, Secim, useBildirim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { useFormKimligi } from '../../ortak/veri/form-kimligi.ts';
import { ARAC_TURLERI, ARAC_TURU_ADI } from './bicim.ts';
import { kutuMetni, kutuSayisi, sayiHatasi } from './form-sayi.ts';
import { useAracKomutu } from './veri.ts';

interface Taslak {
  ad: string; tur: AracTuru; plaka: string; kapasiteKilogram: string; kapasitePalet: string; musaitBaslangic: string; musaitBitis: string;
  kilometreMaliyeti: string; saatMaliyeti: string; gunlukMaliyet: string; idariAracId: string;
}
const taslakOf = (a: Arac | null): Taslak => ({
  ad: a?.ad ?? '', tur: a?.tur ?? 'kamyonet', plaka: a?.plaka ?? '', kapasiteKilogram: kutuMetni(a?.kapasiteKilogram), kapasitePalet: kutuMetni(a?.kapasitePalet),
  musaitBaslangic: a?.musaitBaslangic ?? '08:00', musaitBitis: a?.musaitBitis ?? '18:00',
  kilometreMaliyeti: kutuMetni(a?.kilometreMaliyeti), saatMaliyeti: kutuMetni(a?.saatMaliyeti), gunlukMaliyet: kutuMetni(a?.gunlukMaliyet), idariAracId: a?.idariAracId?.toString() ?? '',
});
type IdariArac = NonNullable<AraclarCevabi['idariAraclar']>[number];
const yalinPlaka = (p: string): string => p.replace(/[^0-9a-z]/gi, '').toUpperCase();
// Aynı idari araç iki araca bağlanamaz; öteki aktif araçların tuttuğu seçenekte çıkmaz.
const baglanabilir = (idari: readonly IdariArac[], araclar: readonly Arac[], kendiId: number | null): IdariArac[] =>
  idari.filter((i) => !araclar.some((a) => a.aktif && a.id !== kendiId && a.idariAracId === i.id));
const TUR_SECENEKLERI = ARAC_TURLERI.map((t) => ({ deger: t, baslik: ARAC_TURU_ADI[t] }));
const ORANLAR = [
  { alan: 'kilometreMaliyeti', oran: 'kilometre', etiket: 'TL/km', ipucu: 'Yakıt, lastik ve bakım; kilometre başına', enCok: 100_000 },
  { alan: 'saatMaliyeti', oran: 'saat', etiket: 'Sürücü TL/sa', ipucu: 'Sürücünün saatlik işveren maliyeti (çıkıştan dönüşe)', enCok: 100_000 },
  { alan: 'gunlukMaliyet', oran: 'gunluk', etiket: 'Günlük TL', ipucu: 'Araç o gün kullanılırsa sabit gider (kira, amortisman, sigorta)', enCok: 1_000_000 },
] as const;

function aracHatalari(t: Taslak, oranVar: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  if (t.ad.trim() === '') h.ad = 'Aracın adını yazın.';
  const kg = t.kapasiteKilogram.trim() === '' ? 'Taşıyabildiği ağırlığı yazın.' : sayiHatasi(t.kapasiteKilogram, { ornek: '1500', enCok: 100_000 });
  const palet = t.kapasitePalet.trim() === '' ? 'Palet sayısını yazın; almıyorsa 0.' : sayiHatasi(t.kapasitePalet, { ornek: '4', sifir: true, enCok: 100, tam: true });
  if (kg !== undefined) h.kapasiteKilogram = kg;
  if (palet !== undefined) h.kapasitePalet = palet;
  if (t.musaitBaslangic === '') h.musaitBaslangic = 'Saati yazın.';
  if (t.musaitBitis === '') h.musaitBitis = 'Saati yazın.';
  else if (t.musaitBaslangic !== '' && t.musaitBitis <= t.musaitBaslangic) h.musaitBitis = 'Müsaitlik bitişi başlangıçtan sonra olmalı.';
  if (oranVar) for (const o of ORANLAR) { const x = sayiHatasi(t[o.alan], { ornek: '14,5', sifir: true, enCok: o.enCok }); if (x !== undefined) h[o.alan] = x; }
  return h;
}

// Özet alt çubuktadır: aracın adını ve eksikleri söyler. Boş oranın örnek değeri kendi kutusunda görünür.
function aracOzeti(t: Taslak, h: Readonly<Record<string, string>>): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const satir = (ad: string, git: keyof Taslak): FormOzetSatiri => ({ ad, git, zorunlu: true, deger: h[git] === undefined ? t[git] : null });
  return {
    sonuc: t.ad.trim() || ARAC_TURU_ADI[t.tur],
    satirlar: [
      satir('Ad', 'ad'), satir('Kapasite', 'kapasiteKilogram'), satir('Palet', 'kapasitePalet'),
      satir('Müsait', h.musaitBaslangic === undefined ? 'musaitBitis' : 'musaitBaslangic'),
      ...ORANLAR.filter((o) => h[o.alan] !== undefined).map((o) => satir(o.etiket, o.alan)),
    ],
  };
}

export function AracFormu({ arac, liste, kapat }: { arac: Arac | null; liste: AraclarCevabi; kapat: () => void }) {
  const komut = useAracKomutu(), kimlikle = useFormKimligi({ yalin: 'araç', belirtili: 'aracı' });
  const { bildir } = useBildirim();
  // Pencere açıkken liste yenilenince yetkiye ve idari kayıtlara bağlı alanlar yerinden oynamasın.
  const [{ araclar, ornekMaliyetler, idariAraclar }] = useState(liste);
  const idari = idariAraclar ?? [], secilebilir = baglanabilir(idari, araclar, arac?.id ?? null), oranVar = ornekMaliyetler !== null;
  const [acilis] = useState(() => taslakOf(arac));
  const form = useForm<Taslak>({
    ilk: acilis,
    hataIletisi: 'Araç kaydedilemedi.',
    dogrula: (t) => aracHatalari(t, oranVar),
    kaydet: (t) => {
      const govde: AracGovdesi = {
        ad: t.ad, tur: t.tur, plaka: t.plaka.trim() || null, kapasiteKilogram: kutuSayisi(t.kapasiteKilogram)!, kapasitePalet: kutuSayisi(t.kapasitePalet)!,
        musaitBaslangic: t.musaitBaslangic, musaitBitis: t.musaitBitis,
        kilometreMaliyeti: kutuSayisi(t.kilometreMaliyeti), saatMaliyeti: kutuSayisi(t.saatMaliyeti), gunlukMaliyet: kutuSayisi(t.gunlukMaliyet),
        ...(idari.length > 0 ? { idariAracId: t.idariAracId === '' ? null : Number(t.idariAracId) } : {}),
      };
      return arac === null ? kimlikle((formKimligi) => komut.mutateAsync({ tur: 'ekle', govde, formKimligi })) : komut.mutateAsync({ tur: 'guncelle', id: arac.id, govde: { ...govde, surum: arac.surum } });
    },
    basarili: (_, t) => { bildir('tamam', `${t.ad.trim()} kaydedildi.`); kapat(); },
  });
  const t = form.degerler, bagli = idari.find((i) => String(i.id) === t.idariAracId);
  const ayniPlaka = t.idariAracId !== '' || t.plaka.trim() === '' ? undefined : secilebilir.find((i) => yalinPlaka(i.plaka) === yalinPlaka(t.plaka));
  // Listeden düşmüş bağ kutuda boş görünür ama giderdi.
  const listeDisi = t.idariAracId !== '' && !secilebilir.some((i) => String(i.id) === t.idariAracId);
  return (
    <FormPenceresi acik kapat={kapat} baslik={arac === null ? 'Yeni araç' : 'Aracı düzenle'} form={form} kirli={JSON.stringify(t) !== JSON.stringify(acilis)}
      ozetli={{ simge: 'truck', ...aracOzeti(t, aracHatalari(t, oranVar)) }}>
      <FormKarti simge="truck" baslik="Araç">
        <div className="tc-ozf-alanlar tc-sevkiyat-arac-alanlari">
          <div data-ucte="" className="tc-sevkiyat-tam" data-git="ad"><Girdi etiket="Ad" required maxLength={80} {...form.alan('ad')} /></div>
          <div data-ucte="" className="tc-sevkiyat-yarim" data-git="tur"><Secim etiket="Tür" secenekler={TUR_SECENEKLERI} value={t.tur} hata={form.hata('tur')} onChange={(e) => { form.degistir({ tur: e.target.value as AracTuru }); }} /></div>
          <div data-ucte="" className="tc-sevkiyat-yarim"><Girdi etiket="Plaka" maxLength={20} {...form.alan('plaka')} /></div>
          <div data-yarim="" data-git="kapasiteKilogram"><Girdi etiket="Kapasite (kg)" required inputMode="decimal" autoComplete="off" {...form.alan('kapasiteKilogram')} /></div>
          <div data-yarim="" data-git="kapasitePalet"><Girdi etiket="Kapasite (palet)" required inputMode="numeric" autoComplete="off" {...form.alan('kapasitePalet')} /></div>
          <div data-yarim="" data-git="musaitBaslangic"><Girdi etiket="Müsait başlangıç" type="time" required {...form.alan('musaitBaslangic')} /></div>
          <div data-yarim="" data-git="musaitBitis"><Girdi etiket="Müsait bitiş" type="time" required {...form.alan('musaitBitis')} /></div>
          {idari.length > 0 && (
            <div data-tam="" className="tc-sevkiyat-yer" data-git="idariAracId">
              <Secim etiket="İdari İşler’deki araç" ipucu="Serviste, görevde ya da pasifse o gün iş verilmez; muayene ve bakım uyarısı görünür" bosSecenek="Bağlı değil"
                secenekler={[...(listeDisi ? [{ deger: t.idariAracId, baslik: bagli?.plaka ?? 'Listede olmayan kayıt' }] : []), ...secilebilir.map((i) => ({ deger: String(i.id), baslik: `${[i.plaka, i.markaModel].filter(Boolean).join(' · ')}${i.pasif ? ' (pasif)' : ''}` }))]} {...form.alan('idariAracId')} />
              {ayniPlaka !== undefined && <Dugme simge="car" onClick={() => { form.degistir({ idariAracId: String(ayniPlaka.id) }); }}>Plakası aynı: {ayniPlaka.plaka} ile bağla</Dugme>}
            </div>
          )}
        </div>
        {ornekMaliyetler !== null && (
          <fieldset className="tc-sevkiyat-oranlar">
            <legend>Maliyet oranları (boşsa türün örnek değeri)</legend>
            <div className="tc-ozf-alanlar">
              {ORANLAR.map((o, i) => (
                <div key={o.alan} data-ucte="" className={i === 0 ? 'tc-sevkiyat-tam' : 'tc-sevkiyat-yarim'} data-git={o.alan}>
                  <Girdi etiket={o.etiket} ipucu={o.ipucu} inputMode="decimal" autoComplete="off" placeholder={kutuMetni(ornekMaliyetler[t.tur][o.oran])} {...form.alan(o.alan)} />
                </div>
              ))}
            </div>
          </fieldset>
        )}
      </FormKarti>
    </FormPenceresi>
  );
}
