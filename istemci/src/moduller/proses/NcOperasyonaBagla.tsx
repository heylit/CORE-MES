import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { NcProgramOperasyonGovdesi, NcProgramYazmaCevabi, ProsesNcProgrami, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import { FormPenceresi, Secim, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm } from '../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { TUM_REVIZYONLAR } from './nc.ts';

const etiket = (o: ProsesOperasyonu): string => `OP ${String(o.opNo)} · ${o.ad}`;

// Operasyonu belirsiz ya da rotadan kalkmış programı yürürlükteki rotanın bir operasyonuna bağlar (4996); operasyonu seçtiren programın
// adı, tezgâhı ve takım listesidir.
export function NcOperasyonaBagla({ no, program, baslik, operasyonlar, kapat }: {
  no: number; program: ProsesNcProgrami; baslik: string; operasyonlar: readonly ProsesOperasyonu[]; kapat: () => void;
}) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const hedefler = operasyonlar.filter((o) => !o.fason && o.operasyonId !== null);
  const form = useForm<{ hedef: string }, NcProgramYazmaCevabi>({
    ilk: { hedef: '' },
    hataIletisi: 'Program operasyona bağlanamadı.',
    dogrula: (d): Record<string, string> => (d.hedef === '' ? { hedef: 'Operasyon seçilmeli.' } : {}),
    alanEsle: (alan) => (alan === 'operasyonId' ? 'hedef' : null),
    kaydet: async (d) => {
      const govde: NcProgramOperasyonGovdesi = { surum: program.surum, operasyonId: Number(d.hedef) };
      const c = await tekrarKorumaliGonder((deneme) => api.post<NcProgramYazmaCevabi>(`/proses/nc-programlari/${String(program.id)}/operasyon`, govde,
        { istekKimligi: deneme.istekKimligi, zamanAsimiMs: deneme.zamanAsimiMs, ...(deneme.sinyal ? { sinyal: deneme.sinyal } : {}) }), { istekKimligi });
      void istemci.invalidateQueries({ queryKey: anahtarlar.ncProgram(program.id) });
      await istemci.invalidateQueries({ queryKey: anahtarlar.parca(no) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.ncKutuphanesi() });
      return c;
    },
    basarili: (_, d) => {
      const hedef = hedefler.find((o) => String(o.operasyonId) === d.hedef);
      bildirim.bildir('tamam', `${program.ad} ${hedef === undefined ? 'operasyona' : `${etiket(hedef)} operasyonuna`} bağlandı.${program.durum === 'onayli' ? ' Yeniden onay bekliyor.' : ''}`);
      kapat();
    },
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`Operasyona bağla · ${program.programKimligi ?? program.ad}`} form={form}>
      <p className="tc-proses-not">{baslik}</p>
      <dl className="tc-proses-alanlar">
        <div><dt>Tezgâhtaki ad</dt><dd className="tc-proses-mono">{program.ad}</dd></div>
        <div><dt>Tezgâh</dt><dd>{program.makine?.kod ?? '—'}</dd></div>
        <div><dt>Teknik resim</dt><dd>{program.revizyonKodu === null ? TUM_REVIZYONLAR : `Rev ${program.revizyonKodu}`}</dd></div>
        <div><dt>Takımlar</dt><dd>{program.takimlar.length === 0 ? '—' : program.takimlar.map((t) => t.kart.ad ?? t.kart.kod).join(', ')}</dd></div>
      </dl>
      <Secim etiket="Operasyon" bosSecenek="Seçilmedi" secenekler={hedefler.map((o) => ({ deger: String(o.operasyonId), baslik: `${etiket(o)}${o.tezgah === null ? '' : ` · ${o.tezgah}`}` }))} {...form.alan('hedef')} />
      {program.durum === 'onayli' && (
        <p className="tc-proses-not">Bağlanınca onay düşer; üretim müdürü programı yeniden onaylar. Yayın bekleyen bir değişiklik emrinde bu program varsa emirdeki sürümü de yenilenmelidir.</p>
      )}
    </FormPenceresi>
  );
}
