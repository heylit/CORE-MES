import { useState } from 'react';
import type { DefterFarki, DefterFarklariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { RobotSonucuCevabi } from '#paylasilan/sozlesme/robot-sonucu.ts';
import { Bant, Dugme, DurumKutusu, GitBaglantisi, Kart, Rozet, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { FarkPenceresi } from './FarkPenceresi.tsx';
import { gunluSaat } from './izleme-yorumu.ts';
import { useSurumler } from './sorun-sorgusu.ts';
import { useRobotSonucu, useStokDenetimi, useStokDenetle } from './testler-sorgusu.ts';
import {
  KARAR_BILGISI, buSurumunKosulari, farkMalzemesi, farkMetni, farkYeri, kosuAciklamasi, kosuAdi, kosuSayilari, kosuSurumu, miktar, robotHukmu, sayiMetni, stokHukmu, type RobotKosusu,
} from './testler-yorumu.ts';
import './testler.css';

function Adim({ no, tamam, baslik, ne }: { no: number; tamam: boolean; baslik: string; ne: string }) {
  return (
    <li data-tamam={tamam || undefined}>
      {tamam ? <i role="img" aria-label="Tamam"><Simge ad="check" boyut="k" /></i> : <i aria-hidden="true">{no}</i>}
      <span><b>{baslik}</b><small>{ne}</small></span>
    </li>
  );
}

const farkAnahtari = (f: DefterFarki): string => [f.malzemeId, f.konumId, f.partiId ?? 0, f.statuId ?? 0, f.kaliteDurumu].join('-');

const farkSutunlari = (ac: (f: DefterFarki) => void): readonly Sutun<DefterFarki>[] => [
  { anahtar: 'malzeme', baslik: 'Malzeme', csv: farkMalzemesi, hucre: (f) => <span className="tc-testler-iki"><b>{farkMalzemesi(f)}</b><small>{farkYeri(f)}</small></span> },
  { anahtar: 'fark', baslik: 'Fark', kartRozet: true, kirilmaz: true, csv: farkMetni, hucre: (f) => <Rozet ton="uyari">{farkMetni(f)}</Rozet> },
  { anahtar: 'stok', baslik: 'Stokta', kartta: true, hizala: 'sag', csv: (f) => f.bakiye, hucre: (f) => miktar(f.bakiye) },
  { anahtar: 'hareket', baslik: 'Hareket toplamı', kartta: true, hizala: 'sag', csv: (f) => f.defter, hucre: (f) => miktar(f.defter) },
  {
    anahtar: 'yap', baslik: 'Ne yapmalı', kartta: true, kartTamSatir: true, csv: false,
    hucre: (f) => <Dugme tur="ikincil" simge="eye" aria-label={`Uyuşmazlığı aç: ${farkMalzemesi(f)}`} onClick={(o) => { o.stopPropagation(); ac(f); }}>Aç</Dugme>,
  },
];

function StokSonucu({ d, kurulumAn, simdi, ac }: { d: DefterFarklariCevabi; kurulumAn: string | null; simdi: number; ac: (f: DefterFarki) => void }) {
  const h = stokHukmu(d, kurulumAn, simdi);
  return (
    <>
      <p className="tc-testler-sonuc">
        <Rozet ton={h.ton}>{h.hukum}</Rozet>
        <span>{h.alt}.</span>
        <span className="tc-sistem-soluk">{[d.karsilastirma === null ? null : `Son denetim: ${gunluSaat(d.karsilastirma.zaman, simdi)}`, `${sayiMetni(d.stokSatiri)} stok satırı`].filter((x) => x !== null).join(' · ')}</span>
      </p>
      {d.farklar.length > 0 && <Tablo etiket="Uyuşmayan stok sayıları" kip="kayit" sutunlar={farkSutunlari(ac)} satirlar={d.farklar} satirAnahtari={farkAnahtari} satirSec={ac} serit={() => 'uyari'} />}
    </>
  );
}

function StokKarti({ kurulumAn, simdi }: { kurulumAn: string | null; simdi: number }) {
  const q = useStokDenetimi();
  const denetle = useStokDenetle();
  const [acik, acikYaz] = useState<DefterFarki | null>(null);
  return (
    <Kart baslik="Stok sayıları" simge="ruler" sag={<Dugme tur="birincil" simge="play" yukleniyor={denetle.isPending} disabled={denetle.isPending} onClick={() => { denetle.mutate(); }}>Şimdi denetle</Dugme>}>
      <div className="tc-testler-ic">
        <p className="tc-sistem-soluk">Stokta görünen sayı, hareketlerin toplamına eşit mi? Her gece kendiliğinden bakılır. Denetim stoğu değiştirmez; Logo ve SmartES’e dokunmaz.</p>
        {denetle.isPending && <Bant ton="bilgi" rol="status" baslik="Denetleniyor">Bitene kadar son sonuç aşağıda durur.</Bant>}
        {denetle.isError && <Bant ton="uyari" rol="alert" baslik="Yeni sonuç alınamadı">{hataIletisi(denetle.error, 'Denetim başlatılamadı. Aşağıdaki son sonuçtur.')}</Bant>}
        {denetle.isSuccess && <p role="status" className="tc-sistem-soluk">{denetle.data.kostu ? 'Stok sayıları denetlendi.' : 'Beş dakika içinde denetlenmişti; o sonuç gösteriliyor.'}</p>}
        {q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />
          : q.data === undefined ? <DurumKutusu durum="yukleniyor" /> : <StokSonucu d={q.data} kurulumAn={kurulumAn} simdi={simdi} ac={acikYaz} />}
      </div>
      {acik !== null && <FarkPenceresi f={acik} simdi={simdi} kapat={() => { acikYaz(null); }} />}
    </Kart>
  );
}

const kosuSutunlari = (simdi: number): readonly Sutun<RobotKosusu>[] => [
  { anahtar: 'ad', baslik: 'Deneme', csv: (k) => [kosuAdi(k), k.bitis].filter((x) => x !== null).join(', '), hucre: (k) => <span className="tc-testler-iki"><b>{kosuAdi(k)}</b><small>{k.bitis === null ? 'Bittiği an bilinmiyor' : `Bitti: ${gunluSaat(k.bitis, simdi)}`}</small></span> },
  { anahtar: 'durum', baslik: 'Sonuç', kirilmaz: true, hucre: (k) => <Rozet ton={KARAR_BILGISI[k.karar].ton}>{KARAR_BILGISI[k.karar].ad}</Rozet>, csv: (k) => KARAR_BILGISI[k.karar].ad },
  { anahtar: 'sayi', baslik: 'Adım', kartta: true, kirilmaz: true, hucre: (k) => <span className="tc-testler-adim">{kosuSayilari(k)}</span>, csv: kosuSayilari },
  {
    anahtar: 'ne', baslik: 'Ne demek', kartta: true, kartTamSatir: true, csv: (k) => [kosuAciklamasi(k), ...k.dusenler].join(' | '),
    hucre: (k) => (
      <div className="tc-testler-dusen">
        {kosuAciklamasi(k)}
        {k.dusenler.length > 0 && (
          <details>
            <summary>Düşen adımlar</summary>
            <ul>{k.dusenler.map((d) => <li key={d}>{d}</li>)}</ul>
            {k.dusenAdim > k.dusenler.length && <small>{sayiMetni(k.dusenAdim - k.dusenler.length)} adım daha var.</small>}
          </details>
        )}
      </div>
    ),
  },
];

function RobotSonucu({ r, simdi }: { r: RobotSonucuCevabi; simdi: number }) {
  const kosular = buSurumunKosulari(r);
  const h = robotHukmu(r);
  const baska = r.kosular.filter((k) => k.buSurum !== true);
  return (
    <>
      <p className="tc-testler-sonuc"><Rozet ton={h.ton}>{h.hukum}</Rozet><span>{h.alt}.</span></p>
      {r.hal === 'yok' && <p>Kurulum paketi robot sonucu taşımıyor. Paketi hazırlayana “robot sonucuyla birlikte” isteyin.</p>}
      {kosular.length > 0 && <Tablo etiket="Bu sürümün robot denemeleri" kip="kayit" sutunlar={kosuSutunlari(simdi)} satirlar={kosular} satirAnahtari={(k) => k.ad} serit={(k) => KARAR_BILGISI[k.karar].ton} />}
      {baska.length > 0 && (
        <>
          <p>{r.calisan === null ? 'Çalışan sürüm bilinmiyor; aşağıdaki sonuçların bu sürüme ait olduğu söylenemez.' : 'Aşağıdaki sonuçlar başka bir sürüme aittir; bu sürümü anlatmaz.'}</p>
          <ul className="tc-testler-baska">{baska.map((k) => <li key={k.ad}>{kosuAdi(k)}: {KARAR_BILGISI[k.karar].ad.toLocaleLowerCase('tr')}, sürüm <span className="mono">{kosuSurumu(k)}</span></li>)}</ul>
        </>
      )}
    </>
  );
}

function RobotKarti({ simdi }: { simdi: number }) {
  const q = useRobotSonucu();
  return (
    <Kart baslik="Bu sürümün robot sonucu" simge="clipboard-check">
      <div className="tc-testler-ic">
        <p className="tc-sistem-soluk">Robot uygulamayı örnek veriyle, ayrı bir bilgisayarda baştan sona kullanır; sonucu kurulum paketiyle gelir. Canlıda tıklayarak deneme yapılmaz: gerçek stoktan düşer, SmartES ve Logo’ya gider.</p>
        {q.isError ? <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} /> : q.data === undefined ? <DurumKutusu durum="yukleniyor" /> : <RobotSonucu r={q.data} simdi={simdi} />}
      </div>
    </Kart>
  );
}

// Canlıda deneme bölümü (5110 D4): kurulumdan sonra bakılacak robot sonucu ve yalnız okuyan stok denetimi. Stok yetkisi olmayan kişiye
// stok adımı ve kartı hiç çizilmez.
export function Testler({ simdi = Date.now() }: { simdi?: number }) {
  const yetki = useYetki();
  const stokGorur = yetki.var('stok.eksi-onayla');
  const surumler = useSurumler();
  const denetim = useStokDenetimi();
  const robot = useRobotSonucu();
  if (!yetki.hazir) return <DurumKutusu durum="yukleniyor" />;
  if (!yetki.var('saglik.ayrinti-oku')) return <DurumKutusu durum="bos" mesaj="Bu bölümü görme yetkiniz yok." />;
  const kurulumAn = surumler.data?.satirlar.find((s) => s.commit === surumler.data.calisan)?.ilkAcilis ?? null;
  const stokTamam = denetim.data !== undefined && stokHukmu(denetim.data, kurulumAn, simdi).ton === 'tamam';
  return (
    <div className="tc-testler">
      <ol className="tc-testler-yol" aria-label="Kurulumdan sonra yapılacaklar">
        <Adim no={1} tamam={robot.data !== undefined && robotHukmu(robot.data).ton === 'tamam'} baslik="Kurunca robot sonucuna bakın" ne="Başarısız deneme yaptığınız bir işse, o işi yapmadan önce haber verin." />
        {stokGorur && <Adim no={2} tamam={stokTamam} baslik="Stok sayılarını yeniden denetleyin" ne="Kurulumdan sonra ve sayımdan önce “Şimdi denetle” deyin." />}
        {stokGorur && <Adim no={3} tamam={stokTamam} baslik="Uyuşmazlık varsa satırı açın" ne="Farkı, son hareketleri ve ne yapılacağını gösterir." />}
      </ol>
      {stokGorur && <StokKarti kurulumAn={kurulumAn} simdi={simdi} />}
      <RobotKarti simdi={simdi} />
      <GitBaglantisi to="/sistem/sorunlar">Bulunan sorunlar</GitBaglantisi>
    </div>
  );
}
