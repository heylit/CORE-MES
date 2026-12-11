import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AcikSiparisSatirlariCevabi, FasonIsleriCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Bant, Dugme, Girdi, Pencere, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4394 madde 11 (eski kural "kalsın, Üretim akışından da girilsin"): fason dönüşü Mal kabul'deki komutla yazılır; aynı uç, aynı kurallar
// (hizmet sipariş satırı zorunlu, dönen adet firmada kalana indirilir, kaynağında muayene yoksa parça karantinada GKK bekler). Burada
// yalnız iş emrine bağlı açık hizmet satırı seçilir ve dönen adet yazılır; ayrı stok yolu yoktur, iki yerden giriş tek sayılır.
const tamSayi = (m: string): number | null => (/^\s*\d{1,9}\s*$/.test(m) ? Number(m) : null);
const fasonIsi = (isEmriId: number) => api.get<FasonIsleriCevabi>(`/stok/fason-isleri?isEmriId=${String(isEmriId)}`);

export function FasonDonusPenceresi({ isEmriId, baslik, acik, kapat }: { isEmriId: number; baslik: string; acik: boolean; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const satirlar = useQuery({
    queryKey: [...anahtarlar.hepsi, 'fason-donus', 'satirlar'] as const,
    queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari'), enabled: acik,
  });
  const isler = useQuery({ queryKey: [...anahtarlar.hepsi, 'fason-donus', 'is', isEmriId] as const, queryFn: () => fasonIsi(isEmriId), enabled: acik });
  const is = isler.data?.isler.find((x) => x.isEmriId === isEmriId) ?? null;
  const uygun = (satirlar.data?.satirlar ?? []).filter((s) => s.isEmriId === isEmriId);
  const kalan = is === null ? 0 : Math.max(0, is.gonderilen - is.donen - is.hurda);
  const [satirId, setSatirId] = useState('');
  const [adet, setAdet] = useState<string | null>(null);
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const [hata, setHata] = useState<string | null>(null);
  const [gonderiliyor, setGonderiliyor] = useState(false);
  // Çift tık: bekleme durumu bir sonraki çizimde gelir; araya düşen ikinci tık ikinci istek göndermez.
  const kilit = useRef(false);
  const secili = uygun.find((s) => String(s.id) === satirId) ?? (uygun.length === 1 ? uygun[0] : undefined);
  const adetMetni = adet ?? String(kalan);
  const kapatVeSifirla = () => { setAdet(null); setHata(null); setSatirId(''); kapat(); };
  const onayla = async () => {
    const n = tamSayi(adetMetni);
    if (secili === undefined) { setHata('Hizmet sipariş satırını seçin.'); return; }
    if (is === null || n === null || n <= 0 || n > kalan) { setHata(`Dönen adet 1 ile ${String(kalan)} arasında olmalı.`); return; }
    if (kilit.current) return;
    kilit.current = true;
    const govde: MalKabulGovdesi = {
      tur: 'satin_alma',
      satirlar: [{ malzemeId: is.donenKart.malzemeId, miktar: String(n), parti: null, siparisSatirId: secili.id, fasonIsi: { isEmriId }, ambalaj: null }],
    };
    setGonderiliyor(true);
    try {
      await tekrarKorumaliGonder((d) => api.post('/stok/mal-kabul', govde, d), { istekKimligi: kimlik });
      setKimlik(yeniIstekKimligi());
      // Sunucu dönen adedi firmada kalana indirir; yazılan, işin dönen sayacındaki artıştır (iş listeden düştüyse firmada kalanın hepsi).
      const sonra = (await fasonIsi(isEmriId).catch(() => null))?.isler.find((x) => x.isEmriId === isEmriId);
      const yazilan = sonra === undefined ? kalan : sonra.donen - is.donen;
      bildirim.bildir('tamam', yazilan < n
        ? `${String(n)} istendi, ${String(yazilan)} yazıldı: firmada kalan buydu.`
        : `${String(n)} adet fasondan döndü; parça karar bekliyor.`);
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
      kapatVeSifirla();
    } catch (h) {
      setHata(hataIletisi(h, 'Dönüş yazılamadı.'));
    } finally {
      kilit.current = false;
      setGonderiliyor(false);
    }
  };
  return (
    <Pencere acik={acik} kapat={kapatVeSifirla} baslik={`${baslik}: fason dönüşü`}
      alt={(
        <>
          <Dugme onClick={kapatVeSifirla} disabled={gonderiliyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" yukleniyor={gonderiliyor} disabled={uygun.length === 0 || is === null} onClick={() => { void onayla(); }}>Dönüşü yaz</Dugme>
        </>
      )}>
      <div className="tc-emir-form">
        {is !== null && <p>Firmada {kalan} adet var (gönderilen {is.gonderilen}, dönen {is.donen}). Kaynağında muayene yoksa dönen parça GKK kararına kadar karantinada bekler.</p>}
        {satirlar.isSuccess && uygun.length === 0 && (
          <Bant ton="uyari">Bu işin açık hizmet sipariş satırı yok; dönüş hizmet siparişiyle yazılır. Satın almada sipariş açılınca burada seçilir.</Bant>
        )}
        {uygun.length > 0 && (
          <Secim etiket="Hizmet sipariş satırı" value={secili === undefined ? '' : String(secili.id)} bosSecenek={uygun.length > 1 ? 'Seçin' : undefined}
            secenekler={uygun.map((s) => ({ deger: String(s.id), baslik: `${s.siparisNo} · ${s.tedarikciAdi} · kalan ${s.kalanMiktar} ${s.birim}` }))}
            onChange={(o) => { setSatirId(o.target.value); setKimlik(yeniIstekKimligi()); }} />
        )}
        <Girdi etiket="Dönen adet" inputMode="numeric" value={adetMetni} ipucu={`Firmada kalan ${String(kalan)}.`}
          onChange={(o) => { setAdet(o.target.value); setKimlik(yeniIstekKimligi()); }} />
        {hata !== null && <Bant ton="hata" rol="alert">{hata}</Bant>}
      </div>
    </Pencere>
  );
}
