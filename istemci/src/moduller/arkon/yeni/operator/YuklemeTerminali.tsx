import { CikisOnayi, DurakBitir, DurakKalemleri, irsaliyeMetni, useYukDuraklari, yukKalemAdi, type YukDuragi } from '../../../sevkiyat/disari.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { DepoTerminali, type DepoBaglami, type DepoIsi, type DepoMetinleri } from './DepoTerminali.tsx';

// 3389 a: yükleme standart terminal düzeninde; her durak bir iştir. Yüklendi +1 sıradaki kalemin çıkışını onayla yazar (sayı sunucunun
// çıkışıdır); Eksik +1 sıradaki kalemi eksik işaretler, atlar (bu cihazda). Bitir irsaliye no'yu (gerekiyorsa) yazar ve durağı kapatır.
export const YUK_METINLERI: DepoMetinleri = {
  birim: 'durak', olcu: 'kalem', calisiyor: 'Yükleniyor', sayac: 'Yüklendi', arti: 'Yüklendi +1', yan: 'Eksik', yanArti: 'Eksik +1', basla: 'Yüklemeyi başlat',
  bos: 'Bugün yüklenecek durak yok.',
};

// Sıradaki: eksik işaretlenmemiş ilk bekleyen.
const siradakiKalem = (d: YukDuragi, eksikler: readonly string[] = []) => d.bekleyen.find((k) => !eksikler.includes(k.anahtar)) ?? null;

export function yukDepoIsi(d: YukDuragi): DepoIsi {
  return {
    anahtar: `yuk:${d.durak.anahtar}`,
    no: d.arac,
    ad: d.baslik,
    kimlik: [`Durak ${String(d.sira)} / ${String(d.durakSayisi)}`],
    bekleyenler: d.bekleyen.map((k) => k.anahtar),
    olculer: (eksikler) => { const k = siradakiKalem(d, eksikler); return [{ ad: 'Sıradaki', deger: k ? yukKalemAdi(k) : '—' }, { ad: 'İrsaliye no', deger: irsaliyeMetni(d.durak, d.irsaliyeler) ?? '—' }]; },
    tur: d.bitti ? 'Yola hazır' : '',
    hedef: d.toplam,
    sunucuSayisi: d.cikan,
    bitti: d.bitti,
    alanlar: [
      { etiket: 'Araç', deger: d.arac },
      { etiket: 'Durak', deger: `${String(d.sira)} / ${String(d.durakSayisi)}`, mono: true },
      { etiket: 'Varış', deger: d.baslik },
      { etiket: 'Kalem', deger: `${String(d.toplam)} kalem`, mono: true },
      { etiket: 'İrsaliye no', deger: irsaliyeMetni(d.durak, d.irsaliyeler), mono: true },
    ],
    adimlar: [
      { t: 'Kalemleri araca yükle', d: d.bekleyen[0] ? `Sıradaki: ${yukKalemAdi(d.bekleyen[0])}` : 'Bütün kalemler çıktı', r: true },
      { t: 'Her kalemin çıkışını yaz', d: 'Yüklendi +1 ya da etiketi okut; yazmadan önce onay', r: true },
      ...(d.irsaliyeler.length > 0 ? [{ t: 'İrsaliye no gir', d: '“İşi bitir” ile; yazılmadan durak bitmez', r: true }] : []),
      ...(d.liste ? [{ t: 'Kontrol listesini doldur', d: '“İşi bitir” ile; işaretlenmeyen madde eksik görünür', r: true }] : []),
    ],
  };
}

export function YuklemeTerminali({ dar, yan }: { dar: boolean; yan: boolean }) {
  const v = useYukDuraklari();
  const irsaliyeYazar = (useOturum().data?.islemler ?? []).includes('sevkiyat.is-yaz');
  const duraklar = v.duraklar ?? [];
  const kaynak = (anahtar: string) => duraklar.find((d) => `yuk:${d.durak.anahtar}` === anahtar) ?? null;
  const metin = v.plansiz ? { ...YUK_METINLERI, bos: v.plansiz } : YUK_METINLERI;
  const cikisAc = (b: DepoBaglami, d: YukDuragi) => {
    const k = siradakiKalem(d, b.sayim.eksikler);
    if (!k) { b.bildir('Kalan kalemler eksik işaretli; “İşi bitir” ile durağı kapatın.', 'kotu'); return; }
    b.ac('Çıkış onayı', <CikisOnayi kalem={k} vazgec={b.kapat} yazildi={(m) => { b.kapat(); b.bildir(m); }} />);
  };
  return (
    <DepoTerminali kip="yukle" dar={dar} yan={yan} ilkPanel="kalemler" listeBasligi="Araçtaki duraklar" metin={metin} isler={v.duraklar ? duraklar.map(yukDepoIsi) : null} yukleniyor={v.yukleniyor} hata={v.hata} yenile={v.yenile}
      arti={(b) => { const d = kaynak(b.is.anahtar); if (d) cikisAc(b, d); }}
      yanArti={(b) => {
        const d = kaynak(b.is.anahtar);
        const k = d ? siradakiKalem(d, b.sayim.eksikler) : null;
        if (!k) return null;
        b.guncelle({ eksikler: [...(b.sayim.eksikler ?? []), k.anahtar] });
        b.bildir(`${yukKalemAdi(k)} eksik işaretlendi.`, 'kotu');
        return k.anahtar;
      }}
      bitir={(b) => {
        const d = kaynak(b.is.anahtar);
        if (d) b.ac('Durağı bitir', <DurakBitir durak={d} eksik={b.sayim.yan} irsaliyeYazar={irsaliyeYazar} vazgec={b.kapat} bitti={(m) => { b.bitti(); b.bildir(m); }} />);
      }}
      sekmeler={(b) => {
        const d = kaynak(b.is.anahtar);
        return d ? [{ anahtar: 'kalemler', baslik: 'Kalemler', n: d.toplam, simge: 'box', icerik: (
          <DurakKalemleri durak={d} eksikler={b.sayim.eksikler ?? []} eksikKaldir={(a) => { b.guncelle({ eksikler: (b.sayim.eksikler ?? []).filter((x) => x !== a) }); const k = d.bekleyen.find((x) => x.anahtar === a); if (k) b.bildir(`${yukKalemAdi(k)} eksik işareti kaldırıldı.`); }} bildir={(m) => b.bildir(m, 'kotu')}
            cikisAc={(k) => b.ac('Çıkış onayı', <CikisOnayi kalem={k} vazgec={b.kapat} yazildi={(m) => { b.kapat(); b.bildir(m); }} />)} />
        ) }] : [];
      }} />
  );
}
