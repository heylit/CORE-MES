import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AdetOnizlemeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { CokSatir, Dugme, Girdi, Pencere, Simge, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { sayi } from '../bicim.ts';
import { RR_ANAHTARI, RrHatasi } from '../veri.ts';
import type { useEmirKomutu } from './komut.ts';
import type { Emir } from './kurallar.ts';
import { ADET_DUZENI } from './adet-duzeni.ts';

// 4474: başlamamış emrin adedi (812 a yalnız bu alan için). Pencere bugünkü adedi, yeni adedi ve nedeni alır; sonucu sunucunun ön izlemesi
// söyler (komutla aynı kural): engel varsa Kaydet kapalıdır, uyarılar kaydı durdurmaz. Menü yalnız ekranın bildiği koşulda kapalıdır.
type IhtiyacSatiri = AdetOnizlemeCevabi['ihtiyac'][number];
const SUTUNLAR: readonly Sutun<IhtiyacSatiri>[] = [
  { anahtar: 'malzeme', baslik: 'Malzeme', hucre: (s) => [s.kod ?? `#${String(s.malzemeNo)}`, s.ad].filter(Boolean).join(' · ') },
  { anahtar: 'eski', baslik: 'Bugün', hizala: 'sag', kirilmaz: true, hucre: (s) => `${sayi(Number(s.eski))} ${s.birim ?? ''}`.trim() },
  { anahtar: 'yeni', baslik: 'Yeni', hizala: 'sag', kirilmaz: true, hucre: (s) => `${sayi(Number(s.yeni))} ${s.birim ?? ''}`.trim() },
];

// Menünün kapalı nedeni: ekranın elindeki emir satırından (terminal, malzeme ve takvim koşulunu pencere sunucudan okur).
export function adetMenuNedeni(o: Pick<Emir, 'status' | 'parentId' | 'ustKayit'>, altVar: boolean): string | null {
  if (o.status === 'tamam' || o.status === 'iptal') return 'Kapalı emrin adedi değişmez.';
  if (o.parentId !== null || o.ustKayit === true || altVar) return 'Ana emre geri katıp yeniden bölün.';
  if (o.status === 'uretimde') return 'Üretim başladı; adet değişmez. Eksik için telafi, fazla için bölme kullanın.';
  return null;
}

const gecerliAdet = (m: string): number | null => (/^\d{1,7}$/.test(m.trim()) && Number(m) >= 1 && Number(m) <= 1_000_000 ? Number(m) : null);

export function AdetPenceresi({ emir: o, acik, kapat, komut }: {
  emir: Pick<Emir, 'id' | 'no' | 'qty' | 'surum'>; acik: boolean; kapat: () => void; komut: ReturnType<typeof useEmirKomutu>;
}) {
  const engelKimlik = useId();
  const [adim, setAdim] = useState<1 | 2>(1);
  const [yeniMetin, setYeniMetin] = useState('');
  const [neden, setNeden] = useState('');
  const [sorulan, setSorulan] = useState<number | null>(null);
  // uyariKapat her çizimde yeni işlevdir; bağımlılık olursa kayıt hatasından sonra form silinir. Yalnız pencere açılınca sıfırlanır.
  const uyariKapat = useRef(komut.uyariKapat);
  uyariKapat.current = komut.uyariKapat;
  useEffect(() => {
    if (acik) { setYeniMetin(''); setNeden(''); setSorulan(null); setAdim(1); uyariKapat.current(); }
  }, [acik]);
  const yeni = gecerliAdet(yeniMetin);
  // Yazarken her tuşta istek gitmesin: yeni adet 300 ms durunca sorulur.
  useEffect(() => {
    const t = setTimeout(() => { setSorulan(yeni); }, 300);
    return () => { clearTimeout(t); };
  }, [yeni]);
  const { data, error, isFetching } = useQuery({
    queryKey: [...RR_ANAHTARI, 'adet-onizleme', o.id, sorulan ?? o.qty],
    enabled: acik,
    staleTime: 0,
    queryFn: async () => {
      try {
        return await api.get<AdetOnizlemeCevabi>(`/adimli-emirler/${encodeURIComponent(o.id)}/adet-onizleme?adet=${String(sorulan ?? o.qty)}`);
      } catch (h) { throw new RrHatasi(h); }
    },
  });
  const guncel = data !== undefined && !isFetching && sorulan === yeni;
  const engel = data?.engel ?? null;
  const ayni = yeni !== null && yeni === o.qty;
  const nedenVar = neden.trim() !== '';
  const kaydedilir = guncel && engel === null && yeni !== null && !ayni && nedenVar && !komut.mesgul;
  const kaydet = () => {
    if (!kaydedilir || data === undefined || yeni === null) return;
    void komut.calistir('emir-adet', { id: o.id, adet: yeni, neden: neden.trim(), surum: data.surum }, `Emir adedi ${sayi(o.qty)}'ten ${sayi(yeni)}'e değişti.`)
      .then((c) => { if (c.tamam) kapat(); });
  };
  const ikiAdim = ADET_DUZENI === 'b';
  const adetHatasi = yeniMetin.trim() !== '' && yeni === null ? 'Adet 1 ile 1.000.000 arasında tam sayı olmalı.' : ayni ? 'Bugünkü adetle aynı.' : undefined;

  const form = (
    <div className="tc-rr3-adet-form">
      <div className="tc-rr3-adet-ikili">
        <Girdi etiket="Bugünkü adet" value={sayi(o.qty)} readOnly />
        <Girdi etiket="Yeni adet" inputMode="numeric" required value={yeniMetin} onChange={(e) => { setYeniMetin(e.target.value); }} hata={adetHatasi} data-ilk-odak />
      </div>
      <CokSatir etiket="Neden" required rows={2} maxLength={500} value={neden} onChange={(e) => { setNeden(e.target.value); }}
        ipucu="Emrin kayıt defterinde eski ve yeni adetle görünür." />
    </div>
  );
  const sonuc = (
    <section className="tc-rr3-adet-sonuc" aria-label="Sonuç" aria-busy={isFetching || undefined}>
      <h4>Sonuç</h4>
      {error && <p className="tc-rr3-uyari-kutu" role="alert"><Simge ad="alert" /><span>Sonuç okunamadı: {error.message}</span></p>}
      {engel !== null && <p className="tc-rr3-uyari-kutu" data-ton="engel" id={engelKimlik}><Simge ad="x" /><span>{engel}</span></p>}
      {engel === null && yeni === null && <p className="tc-rr3-meta">Yeni adedi yazın; ihtiyaç ve uyarılar burada görünür.</p>}
      {data !== undefined && engel === null && yeni !== null && (
        <>
          {data.ihtiyac.length === 0
            ? <p className="tc-rr3-meta">Malzeme ihtiyacı yok.</p>
            : <Tablo etiket="Hammadde ihtiyacı" sutunlar={SUTUNLAR} satirlar={data.ihtiyac} satirAnahtari={(s) => String(s.malzemeNo)} />}
          <ul className="tc-rr3-mesajlar" aria-label="Kaydedince">
            {data.planBayat && <li>Plan “güncel değil” olarak işaretlenir; plan kendiliğinden değişmez.</li>}
            {data.serbestKalan.map((s) => <li key={s.malzemeNo}>Fazla ayrılan {sayi(Number(s.miktar))} {s.kod ?? ''} serbest kalır.</li>)}
            {yeni > o.qty && <li>Artan adet için kendiliğinden ayırma yapılmaz; eksik görünür.</li>}
          </ul>
          {data.uyarilar.map((u) => <p key={u} className="tc-rr3-uyari-kutu" data-ton="uyari" role="status"><Simge ad="alert" /><span>{u}</span></p>)}
        </>
      )}
    </section>
  );

  return (
    <Pencere
      acik={acik} kapat={kapat} baslik={`${o.no} adedini değiştir`} genis={ADET_DUZENI === 'c'}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.mesgul}>Vazgeç</Dugme>
          {ikiAdim && adim === 2 && <Dugme onClick={() => { setAdim(1); }} simge="back">Geri</Dugme>}
          {ikiAdim && adim === 1
            ? <Dugme tur="birincil" simge="next" disabled={yeni === null || ayni || !nedenVar} onClick={() => { setAdim(2); }}>Sonucu gör</Dugme>
            : (
              <Dugme tur="birincil" simge="check" onClick={kaydet} yukleniyor={komut.mesgul} disabled={!kaydedilir}
                {...(engel !== null ? { 'aria-describedby': engelKimlik } : {})}>
                Kaydet
              </Dugme>
            )}
        </>
      )}
    >
      <div className="tc-rr3-arsiv tc-rr3-adet" data-duzen={ADET_DUZENI}>
        {(!ikiAdim || adim === 1) && form}
        {ikiAdim && adim === 2 && <p className="tc-rr3-meta">{sayi(o.qty)} → {yeni === null ? '—' : sayi(yeni)} · {neden.trim()}</p>}
        {(!ikiAdim || adim === 2 || engel !== null) && sonuc}
        {komut.uyari !== null && <p className="tc-rr3-uyari-kutu" data-ton="engel" role="alert"><Simge ad="x" /><span>Kaydedilmedi: {komut.uyari.metin}</span></p>}
      </div>
    </Pencere>
  );
}
