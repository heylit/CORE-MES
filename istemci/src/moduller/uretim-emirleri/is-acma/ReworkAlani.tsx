import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { IsAcmaCevabi } from '#paylasilan/sozlesme/is-acma.ts';
import { KURAL_GECISI_GEREKCE_EN_AZ, KURAL_GECISI_GEREKCE_EN_COK, sayilmayanMetni } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import type { HataliCevabi, HataliGovdesi, HataliLotSecimi, HataliSayilmayanSorusu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Bant, CokSatir, Dugme, FormHucre, FormIzgara, Girdi, KayitHatasi, Secim, useBildirim } from '../../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../../ortak/veri/korumali-komut.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { useBekleyenIsler } from '../bekleyen-isler/BekleyenIsler.tsx';
import { AltDugmeler, adetMetni, hataliAlanaGit, type IsAcmaYuvalari } from './ortak.tsx';

type Kayit = IsAcmaCevabi['rework']['kayitlar'][number];
const ILK_KAYIT = 3;

function OneriDugmesi({ hataliKaydiId, yuva }: { hataliKaydiId: number; yuva: NonNullable<IsAcmaYuvalari['reworkOnayla']> }) {
  const { sorgu } = useBekleyenIsler();
  const [acilan, acilanYaz] = useState<BekleyenIs | null>(null);
  const is = sorgu.data?.isler.find((i) => i.tur === 'oneri' && i.rework?.hataliKaydiId === hataliKaydiId);
  if (is === undefined && sorgu.isError) return <Dugme simge="rotate" yukleniyor={sorgu.isFetching} onClick={() => { void sorgu.refetch(); }}>Öneri okunamadı, yeniden dene</Dugme>;
  return (
    <>
      <Dugme simge="check" disabled={is === undefined} onClick={() => { if (is !== undefined) acilanYaz(is); }}>İncele ve onayla</Dugme>
      {acilan !== null && yuva({ is: acilan, kapat: () => { acilanYaz(null); } })}
    </>
  );
}

// Emrin sonuçlanmamış hatalı parçaları: karar kalitenin, karardan sonra rework adımını doldurmak planlamanındır.
export function ReworkKayitlari({ kayitlar, yuvalar }: { kayitlar: readonly Kayit[]; yuvalar: IsAcmaYuvalari }) {
  const yonlendir = useNavigate();
  const y = useYetki();
  const [dolan, dolanYaz] = useState<Kayit | null>(null);
  const [hepsi, hepsiYaz] = useState(false);
  // Tek kayıt fazlaysa düğme yerine kaydın kendisi yazar.
  const gizli = hepsi || kayitlar.length <= ILK_KAYIT + 1 ? 0 : kayitlar.length - ILK_KAYIT;
  return (
    <>
      {kayitlar.slice(0, kayitlar.length - gizli).map((k) => {
        const yer = `OP ${String(k.opNo)} ${k.opAd}, ${k.neden}`;
        if (k.oneri === 'imzada') {
          return <Bant key={k.id} ton="uyari" rol="note">Kalite {adetMetni(k.adet)} için rework önerdi ({k.hedefEmir.emirNo}, {yer}). Kurul imzaları sürüyor; tamamlanınca planlamanın onayına düşer.</Bant>;
        }
        if (k.oneri === 'bekliyor') {
          return (
            <Bant key={k.id} ton="bilgi" rol="note" eylem={y.var('uretim-emirleri.adim-yaz') && yuvalar.reworkOnayla !== undefined ? <OneriDugmesi hataliKaydiId={k.id} yuva={yuvalar.reworkOnayla} /> : undefined}>
              Kalite {adetMetni(k.adet)} için rework önerdi ({k.hedefEmir.emirNo}, {yer}). Planlama onaylayınca adım açılır.
            </Bant>
          );
        }
        if (k.karar === null) {
          return (
            <Bant key={k.id} ton="uyari" rol="note" eylem={y.var('kalite-merkezi.onayla')
              ? <Dugme onClick={() => { void yonlendir(`/kalite-merkezi/hatali-parcalar?ac=${String(k.id)}`); }}>Karar ver</Dugme> : undefined}>
              {adetMetni(k.adet)} hatalı parça kalite kararını bekliyor ({k.hedefEmir.emirNo}, {yer}). Rework’e kalite karar verir.
            </Bant>
          );
        }
        if (k.adimDolu) return <Bant key={k.id} ton="tamam" rol="note">{adetMetni(k.adet)} için rework açıldı ({k.hedefEmir.emirNo}, {yer}); başlamayı bekliyor.</Bant>;
        const doldurur = k.reworkIsEmriId !== null && y.var('uretim-emirleri.adim-yaz') && yuvalar.reworkDoldur !== undefined;
        return (
          <Bant key={k.id} ton="bilgi" rol="note" eylem={doldurur ? <Dugme simge="wrench" onClick={() => { dolanYaz(k); }}>{k.yazilanIs === null ? 'Rework adımını doldur' : 'Makine ya da firma seç'}</Dugme> : undefined}>
            {k.yazilanIs === null ? `Kalite ${adetMetni(k.adet)} için rework dedi (${k.hedefEmir.emirNo}, ${yer}). Rework adımı boş; planlama doldurunca plana düşer.`
              : `${adetMetni(k.adet)} için rework açıldı (${k.hedefEmir.emirNo}, ${yer}): ${k.yazilanIs.ad}. Makinesi ya da firması seçilmedi; seçilince plana düşer.`}
          </Bant>
        );
      })}
      {gizli > 0 && <div><Dugme onClick={() => { hepsiYaz(true); }}>{String(gizli)} kayıt daha</Dugme></div>}
      {dolan !== null && dolan.reworkIsEmriId !== null && yuvalar.reworkDoldur?.({ emirId: dolan.hedefEmir.id, isEmriId: dolan.reworkIsEmriId, ilk: dolan.yazilanIs, kapat: () => { dolanYaz(null); } })}
    </>
  );
}

const ayrintiOku = <T extends { neden: string }>(h: unknown, neden: T['neden']): T | null => {
  const a = h instanceof ApiHatasi ? h.govde.ayrinti as Partial<T> | null | undefined : null;
  return a?.neden === neden ? a as T : null;
};

interface Form { isEmriId: string; adet: string; kod: string; sayildi: '' | 'hayir' | 'evet'; aciklama: string; lotId: string; sayilmayan: string }
type Alan = keyof Form;

// Ayrılmış hatalı parçası olmayan emirde rework, parçanın hatalıya ayrılmasıyla başlar; terminaldeki "Hatalı" ile aynı komuttur.
export function ReworkAlani({ d, alt, kapat, yenile }: { d: IsAcmaCevabi; alt: HTMLElement | null; kapat: () => void; yenile?: (() => void) | undefined }) {
  const istemci = useQueryClient();
  const yonlendir = useNavigate();
  const { bildir } = useBildirim();
  const y = useYetki();
  const kok = useRef<HTMLDivElement>(null);
  const acik = d.rework.adimlar.filter((a) => a.engel === null);
  const kapali = d.rework.adimlar.filter((a) => a.engel !== null);
  const bos = (): Form => ({ isEmriId: acik.length === 1 ? String(acik[0]!.isEmriId) : '', adet: '', kod: '', sayildi: '', aciklama: '', lotId: '', sayilmayan: '' });
  const [f, fYaz] = useState<Form>(bos);
  const [hatalar, hatalarYaz] = useState<Partial<Record<Alan, string>>>({});
  const [lotlar, lotlarYaz] = useState<HataliLotSecimi['lotlar'] | null>(null);
  const [soru, soruYaz] = useState<HataliSayilmayanSorusu | null>(null);
  const kararVerir = y.var('kalite-merkezi.onayla');
  const komut = useKorumaliKomut<HataliGovdesi, HataliCevabi>({
    gonder: (g, deneme) => api.post<HataliCevabi>(`/uretim-emirleri/${String(d.emir.id)}/hatali`, g, deneme),
    onSuccess: async (c, g) => {
      bildir('tamam', `${adetMetni(g.adet)} hatalıya ayrıldı (${c.hedefEmir.emirNo}), kalite kararını bekliyor.${c.uyari === null ? '' : ` ${c.uyari}`}`);
      // Kararı da veren kişi kaydı pencerede görür ve kararına oradan geçer.
      if (kararVerir) { fYaz(bos()); lotlarYaz(null); soruYaz(null); } else kapat();
      yenile?.();
      await istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
    },
    onError: (h) => {
      const lot = ayrintiOku<HataliLotSecimi>(h, 'lot-secilmeli');
      const sayilmayan = ayrintiOku<HataliSayilmayanSorusu>(h, 'onceki-operasyonda-sayilmadi');
      if (lot !== null) { lotlarYaz(lot.lotlar); hatalarYaz({ lotId: 'Bu işte birden çok lot var; parçanın etiketindeki lotu seçin.' }); hataliAlanaGit(kok.current); }
      if (sayilmayan !== null) { soruYaz(sayilmayan); hatalarYaz({ sayilmayan: `${sayilmayanMetni(sayilmayan)}. Ayırmak için nedenini yazın.` }); hataliAlanaGit(kok.current); }
    },
  });
  if (d.rework.yol === 'uygunsuzluk') {
    const on = new URLSearchParams({ yeni: '1', parcaNo: d.emir.parcaNo, parcaAdi: d.emir.parcaAd });
    return (
      <Bant ton="bilgi" rol="note" eylem={y.var('kalite-merkezi.yaz')
        ? <Dugme tur="birincil" simge="alert" onClick={() => { void yonlendir(`/kalite-merkezi/uygunsuzluklar?${on.toString()}`); }}>Uygunsuzluk aç</Dugme> : undefined}>
        {d.rework.engel} Uygunsuzlukta “Lot / seri no” alanına ürünün lotunu yazın.
      </Bant>
    );
  }
  if (d.rework.yol !== 'form') {
    return d.rework.engel === null && d.rework.yol === 'parti' ? <Bant ton="uyari" rol="note">Bu partinin de partileri var; rework en alttaki partide açılır.</Bant>
      : <Bant ton="uyari" rol="note">{d.rework.engel}</Bant>;
  }
  if (!y.var('terminal.uret')) {
    return <Bant ton="bilgi" rol="note">Hatalı parçayı operatör terminalde ayırır, kararını kalite verir. Rework kararından sonra adımı planlama buradan doldurur.</Bant>;
  }
  const yaz = (p: Partial<Form>) => {
    fYaz((o) => ({ ...o, ...p }));
    hatalarYaz((o) => Object.fromEntries(Object.entries(o).filter(([k]) => !(k in p))));
    // Lot ve sayılmayan parça sorusu gönderilen adım ve adet içindir.
    if ('isEmriId' in p || 'adet' in p || 'sayildi' in p) { lotlarYaz(null); soruYaz(null); fYaz((o) => ({ ...o, lotId: '', sayilmayan: '' })); }
  };
  const gonder = () => {
    const adet = Number(f.adet);
    const h: Partial<Record<Alan, string>> = {
      ...(f.isEmriId === '' ? { isEmriId: 'Operasyonu seçin.' } : {}),
      ...(!/^\d+$/.test(f.adet.trim()) || adet < 1 ? { adet: 'Adet en az 1 olan tam sayı olmalı.' } : adet > d.emir.adet ? { adet: `Emirde ${adetMetni(d.emir.adet)} var.` } : {}),
      ...(f.kod === '' ? { kod: 'Nedeni seçin.' } : {}),
      ...(f.sayildi === '' ? { sayildi: 'Parçanın sayılıp sayılmadığını seçin.' } : {}),
      ...(lotlar !== null && f.lotId === '' ? { lotId: 'Lotu seçin.' } : {}),
      ...(soru !== null && f.sayilmayan.trim().length < KURAL_GECISI_GEREKCE_EN_AZ ? { sayilmayan: `Nedenini en az ${String(KURAL_GECISI_GEREKCE_EN_AZ)} harfle yazın.` } : {}),
    };
    hatalarYaz(h);
    if (Object.keys(h).length > 0) { hataliAlanaGit(kok.current); return; }
    komut.mutate({
      isEmriId: Number(f.isEmriId), hurdaNedeniKodu: f.kod, adet, aciklama: f.aciklama.trim() || null,
      ...(f.lotId === '' ? { lotSorulur: true } : { refakatPartisiId: Number(f.lotId) }),
      ...(f.sayildi === 'evet' ? { saglamdan: true } : {}),
      ...(f.sayilmayan.trim() === '' ? {} : { sayilmayanNedeni: f.sayilmayan.trim() }),
    });
  };
  // Sunucunun lot ve neden sorusu alanın kendisinde yazar; bantta yalnız ret durur.
  const ret = komut.isError && ayrintiOku<HataliLotSecimi>(komut.error, 'lot-secilmeli') === null && ayrintiOku<HataliSayilmayanSorusu>(komut.error, 'onceki-operasyonda-sayilmadi') === null;
  return (
    <div ref={kok} className="tc-isa-alan">
      <p className="tc-emir-not">Hatalı parçaları burada ayırın; rework’e kalite karar verir. Aynı parça yeniden işlenir, yeni hammadde düşmez.</p>
      <FormIzgara>
        <FormHucre genislik="yarim">
          <Secim etiket="Görüldüğü operasyon" required bosSecenek="Seçin" value={f.isEmriId} hata={hatalar.isEmriId}
            secenekler={acik.map((a) => ({ deger: String(a.isEmriId), baslik: `OP ${String(a.opNo)} ${a.ad}` }))} onChange={(o) => { yaz({ isEmriId: o.target.value }); }} />
        </FormHucre>
        <FormHucre genislik="yarim">
          <Girdi etiket="Hatalı adet" required inputMode="numeric" autoComplete="off" value={f.adet} hata={hatalar.adet} onChange={(o) => { yaz({ adet: o.target.value }); }} />
        </FormHucre>
        <FormHucre genislik="yarim">
          <Secim etiket="Neden" required bosSecenek="Seçin" value={f.kod} hata={hatalar.kod}
            secenekler={d.rework.nedenler.map((n) => ({ deger: n.kod, baslik: n.ad }))} onChange={(o) => { yaz({ kod: o.target.value }); }} />
        </FormHucre>
        <FormHucre genislik="yarim">
          <Secim etiket="Parça sayıldı mı?" required bosSecenek="Seçin" value={f.sayildi} hata={hatalar.sayildi}
            secenekler={[{ deger: 'hayir', baslik: 'Henüz sayılmadı' }, { deger: 'evet', baslik: 'Sağlam sayılmıştı, sayımdan düşer' }]}
            onChange={(o) => { yaz({ sayildi: o.target.value as Form['sayildi'] }); }} />
        </FormHucre>
        {lotlar !== null && (
          <FormHucre genislik="yarim">
            <Secim etiket="Parçanın lotu" required bosSecenek="Seçin" value={f.lotId} hata={hatalar.lotId}
              secenekler={lotlar.map((l) => ({ deger: String(l.id), baslik: `${l.lotNo} · ${l.kalan === null ? 'adedi bilinmiyor' : adetMetni(l.kalan)}` }))}
              onChange={(o) => { yaz({ lotId: o.target.value }); }} />
          </FormHucre>
        )}
        {soru !== null && (
          <FormHucre genislik="tam">
            <CokSatir etiket="Önceki operasyonda sayılmamış parçanın nedeni" required rows={2} maxLength={KURAL_GECISI_GEREKCE_EN_COK} value={f.sayilmayan} hata={hatalar.sayilmayan} onChange={(o) => { yaz({ sayilmayan: o.target.value }); }} />
          </FormHucre>
        )}
        <FormHucre genislik="tam"><CokSatir etiket="Açıklama" rows={2} maxLength={300} value={f.aciklama} onChange={(o) => { yaz({ aciklama: o.target.value }); }} /></FormHucre>
      </FormIzgara>
      {kapali.length > 0 && (
        <ul className="tc-isa-kapali" aria-label="Seçilemeyen operasyonlar">
          {kapali.map((a) => <li key={a.isEmriId}>OP {a.opNo} {a.ad}: {a.engel}</li>)}
        </ul>
      )}
      <KayitHatasi ileti={ret ? hataIletisi(komut.error, 'Hatalı parça ayrılamadı.') : null} />
      <AltDugmeler alt={alt}>
        <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
        <Dugme tur="birincil" yukleniyor={komut.isPending} onClick={gonder}>Parçaları ayır, kaliteye gönder</Dugme>
      </AltDugmeler>
    </div>
  );
}
