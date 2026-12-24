import type { Oge } from '#paylasilan/sozlesme/formlar.ts';
import { baslangicSatirlari } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { Simge } from '../../ortak/arayuz/index.ts';
import { ALAN_TIPI_ADI, KAYNAK_ADI, OGE_BILGISI, hesapMetni, kosulMetni, ogeNumaralari, yarimMi, yinelenenBasliklar } from './gorunum.ts';
import { Izgara, Yaklasinca, cokHucreli } from './Izgara.tsx';

// Şablonun kâğıt düzeninde salt okunur görünümü (karar 4016 a: A kâğıt düzeni): başlıktan sonra öğeler sırayla, altta imza bloğu.
export function OgeGovdesi({ oge }: { oge: Oge }) {
  switch (oge.tur) {
    case 'alan':
      return <div className="tc-frm-kutu">{ALAN_TIPI_ADI[oge.tip]}{oge.birim ? ` (${oge.birim})` : ''}{oge.secenekler.length > 0 ? `: ${oge.secenekler.join(', ')}` : ''}</div>;
    case 'bagli-alan':
      return <div className="tc-frm-kutu"><Simge ad="route" boyut="k" /> {KAYNAK_ADI[oge.kaynak]} sistemden seçilir</div>;
    case 'kontrol-maddeleri':
      return (
        <div className="tc-frm-tablo-sar">
          <table className="tc-frm-tablo tc-frm-tablo-madde">
            <thead><tr><th scope="col">Madde</th><th scope="col">Uygun</th><th scope="col">Uygun değil</th>{oge.udVar && <th scope="col">UD</th>}</tr></thead>
            <tbody>{oge.maddeler.map((m, i) => <tr key={`${String(i)}-${m}`}><td>{m}</td><td /><td />{oge.udVar && <td />}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'puan-tablosu':
      return (
        <div className="tc-frm-tablo-sar">
          <table className="tc-frm-tablo">
            <thead><tr><th scope="col">Ölçüt</th><th scope="col">Ağırlık</th><th scope="col">{`Puan (1-${String(oge.olcek)})`}</th></tr></thead>
            <tbody>{oge.olcutler.map((o, i) => <tr key={`${String(i)}-${o.ad}`}><td>{o.ad}</td><td>{o.agirlik}</td><td /></tr>)}</tbody>
          </table>
        </div>
      );
    case 'tablo':
      return (
        <div className="tc-frm-tablo-sar">
          <table className="tc-frm-tablo">
            <thead><tr>{oge.sutunlar.map((s, i) => <th key={`${String(i)}-${s.ad}`} scope="col">{s.ad}</th>)}{oge.sutunlar.some((s) => s.tur === 'olculen') && <th scope="col">Sonuç</th>}</tr></thead>
            <tbody>{baslangicSatirlari(oge).map((satir, n) => <tr key={n}>{satir.map((h, i) => <td key={i}>{h}</td>)}{oge.sutunlar.some((s) => s.tur === 'olculen') && <td />}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'faaliyet-tablosu':
      return (
        <div className="tc-frm-tablo-sar">
          <table className="tc-frm-tablo">
            <thead><tr><th scope="col">Faaliyet</th><th scope="col">Sorumlu</th><th scope="col">Termin</th><th scope="col">Durum</th></tr></thead>
            <tbody><tr><td /><td /><td /><td /></tr></tbody>
          </table>
        </div>
      );
    case 'sabit-metin':
      return <p className="tc-frm-metin">{oge.metin}</p>;
    case 'ek':
      return <div className="tc-frm-kutu"><Simge ad="camera" boyut="k" /> {`En çok ${String(oge.enCok)} dosya ya da fotoğraf`}</div>;
    case 'bolum-basligi':
      return null;
    case 'imza-kutulari':
      return <ImzaKutulari roller={oge.roller} />;
    case 'izgara':
      return <Izgara oge={oge} />;
  }
}

// 4102: rol adlı imza kutuları; kâğıtta elle imzalanır, ekranda boş kutu.
export function ImzaKutulari({ roller }: { roller: readonly string[] }) {
  return (
    <div className="tc-frm-imza tc-frm-imza-kutulari">
      {roller.map((r, i) => <div key={`${String(i)}-${r}`}><span>{r}</span><strong>Ad soyad · tarih · imza</strong></div>)}
    </div>
  );
}

// Öğenin kâğıttaki kabı: bölüm başlığı ara başlık gibi, yarım alan yanındakiyle aynı satırda.
export const ogeSinifi = (o: Oge, ek = 'tc-frm-oge'): string =>
  [ek, o.tur === 'bolum-basligi' ? 'tc-frm-bolum-basligi' : null, yarimMi(o) ? 'tc-frm-yarim' : null].filter(Boolean).join(' ');

export function FormOgeleri({ ogeler }: { ogeler: readonly Oge[] }) {
  if (ogeler.length === 0) return <p className="tc-frm-soluk">Şablonda henüz öğe yok. Öğe ekle düğmeleriyle ekleyin.</p>;
  const numaralar = ogeNumaralari(ogeler);
  const yinelenen = yinelenenBasliklar(ogeler);
  const parca = cokHucreli(ogeler);
  return (
    <ol className="tc-frm-ogeler">
      {ogeler.map((o, i) => {
        const no = numaralar[i] ?? null;
        const kosul = kosulMetni(o, ogeler);
        return (
          <li key={o.anahtar} className={ogeSinifi(o)}>
            <h3 className={yinelenen[i] === true ? 'tc-gizli-etiket' : 'tc-frm-oge-baslik'}>
              {no !== null && <span className="tc-frm-no" aria-hidden="true">{no}</span>}
              {o.baslik}
              {'zorunlu' in o && o.zorunlu === true && <span className="tc-frm-zorunlu" aria-label="zorunlu"> *</span>}
            </h3>
            {o.ipucu && <p className="tc-frm-soluk">{o.ipucu}</p>}
            {kosul !== null && <p className="tc-frm-soluk">{`${kosul} görünür.`}</p>}
            {o.tur === 'alan' && o.hesap != null && <p className="tc-frm-soluk">{`Hesaplanır: ${hesapMetni(o.hesap, ogeler)}`}</p>}
            {parca && o.tur === 'izgara' ? <Yaklasinca satir={o.satir}><OgeGovdesi oge={o} /></Yaklasinca> : <OgeGovdesi oge={o} />}
          </li>
        );
      })}
    </ol>
  );
}

// Şablonda boş satır; kayıtta ad ve zaman (onay sonraki adımda yazılır).
export function ImzaBlogu({ hazirlayan, onaylayan }: { hazirlayan?: string | null; onaylayan?: string | null }) {
  const satir = (d: string | null | undefined) => (d ? <strong className="tc-frm-imza-dolu">{d}</strong> : <strong>Ad soyad · tarih</strong>);
  return (
    <div className="tc-frm-imza">
      <div><span>Hazırlayan</span>{satir(hazirlayan)}</div>
      <div><span>Onaylayan</span>{satir(onaylayan)}</div>
    </div>
  );
}

export const ogeAdi = (o: Oge): string => OGE_BILGISI[o.tur].ad;
