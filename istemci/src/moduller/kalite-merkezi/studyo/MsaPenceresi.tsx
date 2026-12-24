import { useState } from 'react';
import type { KmMsaCalismasi } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { DurumKutusu, Dugme, Girdi, OnayPenceresi, Rozet, Secim, Sekmeler, Tablo, kayitIziSutunu, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { IsCercevesi } from './IsCercevesi.tsx';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import {
  DURUM_ADI, OPERATOR_HARFLERI, doluHucre, hucreMetni, hucreOku, hucreSayisi, msaGovdesi, sayiYaz, tabloKur, taslaktan, yeniTaslak, type MsaTaslagi,
} from './msa.ts';
import { useMsaCalismalari, useMsaKaldir, useMsaKaydet } from './veri.ts';

// MSA / GRR (3848-4, APQP alt aracı): resmin bir balonu için parça x operatör x tekrar ölçümü, ortalama-açıklık sonucu.
// Liste ve sonuç herkes içindir; çalışma açmak, ölçüm girmek ve kaldırmak kalite onayında. Telefonda operatör sekmeyle değişir.
const durumRozeti = (c: KmMsaCalismasi) => (c.durum === null ? (c.sonuc === null ? <Rozet ton="pasif">Eksik ölçüm</Rozet> : '—')
  : <Rozet ton={DURUM_ADI[c.durum].ton}>{DURUM_ADI[c.durum].metin}</Rozet>);
const yuzdeGrr = (c: KmMsaCalismasi): string => {
  if (c.sonuc === null) return '—';
  return c.sonuc.yuzdeGrrTolerans === null ? `%${sayiYaz(c.sonuc.yuzdeGrr, 1)} (süreç)` : `%${sayiYaz(c.sonuc.yuzdeGrrTolerans, 1)} (tolerans)`;
};

function Sonuc({ c }: { c: KmMsaCalismasi }) {
  if (c.sonuc === null) {
    return <p className="km-st-soluk">Sonuç bütün hücreler dolunca hesaplanır ({String(doluHucre(c.olcumler))}/{String(hucreSayisi(c.olcumler))} dolu).</p>;
  }
  const s = c.sonuc;
  const satirlar: [string, string, string?][] = [
    ['Tekrarlanabilirlik (EV)', sayiYaz(s.ev), `%${sayiYaz(s.yuzdeEv, 1)}`],
    ['Yeniden üretilebilirlik (AV)', sayiYaz(s.av), `%${sayiYaz(s.yuzdeAv, 1)}`],
    ['GRR', sayiYaz(s.grr), `%${sayiYaz(s.yuzdeGrr, 1)}`],
    ['Parça değişkenliği (PV)', sayiYaz(s.pv), `%${sayiYaz(s.yuzdePv, 1)}`],
    ['Toplam değişkenlik (TV)', sayiYaz(s.tv)],
    ['%GRR (tolerans)', s.yuzdeGrrTolerans === null ? 'Tolerans yok' : `%${sayiYaz(s.yuzdeGrrTolerans, 1)}`, s.yuzdeGrrTolerans === null ? undefined : `tolerans ${sayiYaz(s.tolerans)}`],
    ['Ayırt edilebilen kategori (ndc)', s.ndc === null ? '—' : String(s.ndc)],
  ];
  return (
    <dl className="km-st-msa-sonuc" aria-label="GRR sonucu">
      {satirlar.map(([a, d, ek]) => <div key={a}><dt>{a}</dt><dd><span>{d}</span>{ek === undefined ? null : <span>{ek}</span>}</dd></div>)}
      <div><dt>Değerlendirme</dt><dd>{durumRozeti(c)}</dd></div>
    </dl>
  );
}

function Duzenleyici({ resim, taslak, yaz, kapali }: { resim: KmResim; taslak: MsaTaslagi; yaz: (t: MsaTaslagi) => void; kapali: boolean }) {
  const [op, opYaz] = useState(0);
  const [metin, metinYaz] = useState<Record<string, string>>({});
  const yeni = taslak.id === null;
  const boyut = (operator: number, parca: number, tekrar: number) => {
    yaz({ ...taslak, operatorler: OPERATOR_HARFLERI.slice(0, operator).map((h, i) => taslak.operatorler[i] ?? h), parca, tekrar, olcumler: tabloKur(taslak.olcumler, operator, parca, tekrar) });
    if (op >= operator) opYaz(0);
  };
  const hucre = (p: number, t: number, v: string) => {
    metinYaz((m) => ({ ...m, [`${String(op)}-${String(p)}-${String(t)}`]: v }));
    const { deger } = hucreOku(v);
    yaz({ ...taslak, olcumler: taslak.olcumler.map((o, i) => (i !== op ? o : o.map((pp, j) => (j !== p ? pp : pp.map((tt, k) => (k === t ? deger : tt)))))) });
  };
  const parcalar = Array.from({ length: taslak.parca }, (_, p) => p);
  const sutunlar: Sutun<number>[] = [
    { anahtar: 'parca', baslik: 'Parça', sabit: 'sol', hucre: (p) => String(p + 1) },
    ...Array.from({ length: taslak.tekrar }, (_, t): Sutun<number> => ({
      anahtar: `t${String(t)}`, baslik: `Tekrar ${String(t + 1)}`, csv: false,
      hucre: (p) => {
        const anahtar = `${String(op)}-${String(p)}-${String(t)}`;
        const v = metin[anahtar] ?? hucreMetni(taslak.olcumler[op]?.[p]?.[t] ?? null);
        return (
          <input className="tc-alan-kutu km-st-msa-hucre" inputMode="decimal" disabled={kapali} value={v} aria-invalid={hucreOku(v).hatali || undefined}
            aria-label={`${taslak.operatorler[op] ?? ''} parça ${String(p + 1)} tekrar ${String(t + 1)}`} onChange={(e) => { hucre(p, t, e.target.value); }} />
        );
      },
    })),
  ];
  const sayiSecenekleri = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => ({ deger: String(a + i), baslik: String(a + i) }));
  return (
    <div className="km-st-msa-form">
      <div className="km-st-msa-alanlar">
        <Secim etiket="Karakteristik (balon)" disabled={kapali || !yeni} value={String(taslak.balonNo)}
          secenekler={[...resim.balonlar].sort((a, b) => a.no - b.no).map((b) => ({ deger: String(b.no), baslik: `${String(b.no)} · ${b.nominal}` }))}
          onChange={(e) => { yaz({ ...taslak, balonNo: Number(e.target.value) }); }} />
        <Girdi etiket="Ölçü aleti" maxLength={200} disabled={kapali} value={taslak.alet} onChange={(e) => { yaz({ ...taslak, alet: e.target.value }); }} />
        <Secim etiket="Parça sayısı" disabled={kapali} value={String(taslak.parca)} secenekler={sayiSecenekleri(2, 10)}
          onChange={(e) => { boyut(taslak.operatorler.length, Number(e.target.value), taslak.tekrar); }} />
        <Secim etiket="Operatör sayısı" disabled={kapali} value={String(taslak.operatorler.length)} secenekler={sayiSecenekleri(2, 3)}
          onChange={(e) => { boyut(Number(e.target.value), taslak.parca, taslak.tekrar); }} />
        <Secim etiket="Tekrar sayısı" disabled={kapali} value={String(taslak.tekrar)} secenekler={sayiSecenekleri(2, 3)}
          onChange={(e) => { boyut(taslak.operatorler.length, taslak.parca, Number(e.target.value)); }} />
        <Girdi etiket={`Operatör ${String(op + 1)} etiketi`} maxLength={40} disabled={kapali} value={taslak.operatorler[op] ?? ''}
          onChange={(e) => { yaz({ ...taslak, operatorler: taslak.operatorler.map((o, i) => (i === op ? e.target.value : o)) }); }} />
      </div>
      <Sekmeler etiket="Ölçen operatör" secili={String(op)} sec={(a) => { opYaz(Number(a)); }}
        sekmeler={taslak.operatorler.map((o, i) => ({ anahtar: String(i), baslik: o.trim() || OPERATOR_HARFLERI[i] || String(i + 1) }))} />
      <Tablo etiket="Ölçümler" kip="kaydir" sutunlar={sutunlar} satirlar={parcalar} satirAnahtari={(p) => p} bosMesaj="Parça yok." />
    </div>
  );
}

export function MsaPenceresi({ acik, kapat, gomulu = false, resim, duzenler }: { acik: boolean; kapat: () => void; gomulu?: boolean; resim: KmResim; duzenler: boolean }) {
  const { bildir } = useBildirim();
  const liste = useMsaCalismalari(resim.id);
  const kaydet = useMsaKaydet(resim.id);
  const kaldir = useMsaKaldir(resim.id);
  const [seciliId, seciliYaz] = useState<number | null>(null);
  const [taslak, taslakYaz] = useState<MsaTaslagi | null>(null);
  const [kaldirilacak, kaldirilacakYaz] = useState<KmMsaCalismasi | null>(null);
  const duzenlenebilir = duzenler && resim.eski !== true;
  const calismalar = liste.data?.calismalar ?? [];
  const secili = calismalar.find((c) => c.id === seciliId) ?? null;
  const mesgul = kaydet.isPending || kaldir.isPending;

  const kaydetTikla = () => {
    if (taslak === null) return;
    kaydet.mutate({ id: taslak.id, govde: msaGovdesi(resim.id, taslak) }, {
      onSuccess: ({ calisma }) => { taslakYaz(null); seciliYaz(calisma.id); bildir('tamam', 'MSA çalışması kaydedildi.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'MSA çalışması kaydedilemedi.')); },
    });
  };
  const kaldirOnayla = () => {
    if (kaldirilacak === null) return;
    kaldir.mutate({ id: kaldirilacak.id, surum: kaldirilacak.surum }, {
      onSuccess: () => { kaldirilacakYaz(null); seciliYaz(null); bildir('tamam', 'MSA çalışması kaldırıldı.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'MSA çalışması kaldırılamadı.')); },
    });
  };

  const sutunlar: Sutun<KmMsaCalismasi>[] = [
    { anahtar: 'balon', baslik: 'Karakteristik', sabit: 'sol', kartTamSatir: true, hucre: (c) => `${String(c.balonNo)} · ${c.olcu ?? 'Balon kaldırılmış'}` },
    { anahtar: 'durum', baslik: 'Durum', hucre: durumRozeti, csv: (c) => (c.durum === null ? '' : DURUM_ADI[c.durum].metin) },
    { anahtar: 'grr', baslik: '%GRR', kartta: true, hucre: yuzdeGrr },
    { anahtar: 'ndc', baslik: 'ndc', kartta: true, hucre: (c) => (c.sonuc?.ndc == null ? '—' : String(c.sonuc.ndc)) },
    { anahtar: 'boyut', baslik: 'Parça × operatör × tekrar', kartta: true, hucre: (c) => `${String(c.parcaSayisi)} × ${String(c.operatorler.length)} × ${String(c.tekrarSayisi)}` },
    { anahtar: 'alet', baslik: 'Ölçü aleti', kartta: true, hucre: (c) => c.alet ?? '—' },
    kayitIziSutunu<KmMsaCalismasi>((c) => c.iz),
    { anahtar: 'ac', baslik: '', sabit: 'sag', csv: false, hucre: (c) => <Dugme tur="ikincil" simge="chev-right" onClick={() => { seciliYaz(c.id); }}>Aç</Dugme> },
  ];

  let govde;
  let alt;
  if (taslak !== null) {
    govde = <Duzenleyici resim={resim} taslak={taslak} yaz={taslakYaz} kapali={mesgul} />;
    alt = <><Dugme tur="ikincil" simge="x" disabled={mesgul} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
      <Dugme simge="check" disabled={mesgul || resim.balonlar.length === 0} onClick={kaydetTikla}>Kaydet</Dugme></>;
  } else if (secili !== null) {
    govde = (
      <>
        <p className="km-st-soluk">
          {String(secili.balonNo)} · {secili.olcu ?? 'Balon kaldırılmış'} · {secili.alet ?? 'Alet yazılmadı'} · {secili.operatorler.join(', ')} ·
          {' '}{String(secili.parcaSayisi)} parça × {String(secili.tekrarSayisi)} tekrar
        </p>
        <Sonuc c={secili} />
      </>
    );
    alt = <><Dugme tur="ikincil" simge="back" onClick={() => { seciliYaz(null); }}>Listeye dön</Dugme>
      {duzenlenebilir ? <Dugme tur="ikincil" simge="trash" disabled={mesgul} onClick={() => { kaldirilacakYaz(secili); }}>Kaldır</Dugme> : null}
      {duzenlenebilir ? <Dugme simge="edit" onClick={() => { taslakYaz(taslaktan(secili)); }}>Ölçümleri düzenle</Dugme> : null}</>;
  } else {
    const e = liste.data?.esikler;
    govde = (
      <>
        <p className="km-st-soluk">
          {resim.ad}{resim.revizyon ? ` · Rev ${resim.revizyon}` : ''} · Ortalama-açıklık yöntemi.
          {e && e.yeterli !== null && e.sinir !== null ? ` Eşik: %${sayiYaz(e.yeterli, 1)} altı yeterli, %${sayiYaz(e.sinir, 1)} üstü yetersiz${e.ndcEnAz === null ? '' : `, ndc en az ${String(e.ndcEnAz)}`}.` : ' Eşik tanımlı değil: çalışmalar değerlendirilmez.'}
        </p>
        {liste.isError ? <DurumKutusu durum="hata" hata={liste.error} yenile={() => { void liste.refetch(); }} />
          : liste.isPending ? <DurumKutusu durum="yukleniyor" />
            : <Tablo etiket="MSA çalışmaları" kip="kayit" sutunlar={sutunlar} satirlar={calismalar} satirAnahtari={(c) => c.id} bosMesaj="Bu resimde MSA çalışması yok."
              arac={{ csv: { ad: `msa-${String(resim.id)}`, satirlar: calismalar } }} />}
      </>
    );
    alt = duzenlenebilir
      ? <Dugme simge="plus" disabled={resim.balonlar.length === 0} onClick={() => { taslakYaz(yeniTaslak(resim)); }}>Yeni çalışma</Dugme> : null;
  }

  return (
    <IsCercevesi gomulu={gomulu} acik={acik} kapat={kapat} baslik="MSA / GRR" alt={alt}>
      <div className="km-st-cmm">
        {resim.eski ? <p className="km-st-soluk">Eski revizyon salt okunur; güncel revizyonda düzenlenir.</p> : null}
        {govde}
      </div>
      <OnayPenceresi acik={kaldirilacak !== null} baslik="MSA çalışması kaldırılsın mı?" onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending}
        onayla={kaldirOnayla} vazgec={() => { kaldirilacakYaz(null); }}>
        <p>{kaldirilacak ? `${String(kaldirilacak.balonNo)} · ${kaldirilacak.olcu ?? ''}` : ''} çalışması listeden kalkar.</p>
      </OnayPenceresi>
    </IsCercevesi>
  );
}
