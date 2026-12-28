import type { Db } from '#cekirdek/db.ts';
import { emirDurumlari } from '../../uretim-emirleri/disari.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { acilisPaylari } from '../pay-acilis-kurallar.ts';
import type { Pay, PayYeri } from '../pay-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import * as paySorgulari from '../sorgular/pay/sorgular.ts';
import { artanDokumuOku, dokumunDefteri, dokumunDuranlari } from './artan-defteri.ts';
import { emirAilesi, emirleriyle } from './kol-emri.ts';
import { lotsuzEksiler } from './lotsuz-eksi.ts';
import { emirPaylari } from './rezerv-emri.ts';
import { sartliPaylari } from './sartli-pay.ts';

const yeri = (y: { konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: string }): PayYeri => ({ konumId: y.konumId, partiId: y.partiId, statuId: y.statuId!, kaliteDurumu: y.kaliteDurumu });

// 5247: malzemenin işlenmiş parçası şu an ekranda hangi işinse o. Hem açılış hem gece karşılaştırması bunu okur; hiçbir şey yazmaz.
export async function ekrandakiPaylar(db: Db, malzemeId: number): Promise<Pay[]> {
  const l = [malzemeId];
  const satirlar = (await emirleriyle(db, await sorgular.malzemelerinBakiyeleri(db, l))).filter((x) => x.statuId !== null);
  const sartliSatirlar = satirlar.filter((x) => x.uretimEmriId === null && x.kaliteDurumu === 'sartli' && binde(x.miktar) > 0n);
  const dokum = await artanDokumuOku(db, l, { hepsi: true });
  const c = await emirPaylari(db, l, sartliSatirlar.length === 0 ? [] : l, dokumunDefteri(dokum));
  const sartli = c?.sartli ?? await sartliPaylari(db, sartliSatirlar.length === 0 ? [] : l);
  const lotsuzlar = await lotsuzEksiler(db, l);
  const duranlar = dokumunDuranlari(dokum);
  const durumlar = await emirDurumlari(db, [...new Set([...dokum.values()].flatMap((d) => d.duranlar.map((a) => a.emirId)))]);
  const kapali = (e: number): boolean => !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(e) ?? '');
  const ustLotunda = [...(c?.ustLotunda ?? [])].map(([no, miktar]) => { const [, statuId, emirId] = no.split(':').map(Number) as [number, number, number]; return { statuId, emirId, miktar }; });
  const eksiler = lotsuzlar.flatMap((y) => [...y.eksiler].map(([emirId, miktar]) => ({ konumId: y.konumId, statuId: y.statuId!, emirId, miktar })));
  const gizlenenler = [...dokum.values()].filter((d) => d.duranlar.some((a) => kapali(a.emirId)))
    .flatMap(({ yer, eksiler: l }) => l.map((e) => ({ ...yeri({ ...yer, kaliteDurumu: yer.kaliteDurumu ?? 'serbest' }), emirId: e.emirId, miktar: e.miktar })));
  const eksililer = [...new Set([...eksiler, ...gizlenenler].map((e) => e.emirId))];
  const netler = eksililer.length === 0 ? [] : await emirleriyle(db, await sorgular.emirlerinSatirNetleri(db, l, eksililer));
  const kapaliVar = satirlar.some((x) => x.kaliteDurumu !== 'serbest' && x.kaliteDurumu !== 'sartli');
  const kapaliKaliteNetleri = kapaliVar ? await emirleriyle(db, await paySorgulari.kapaliKaliteNetleri(db, malzemeId)) : [];
  const ayrilanlar = kapaliVar ? (await emirleriyle(db, await sorgular.rezerveler(db, l))).filter((r) => r.statuId !== null && binde(r.miktar) > 0n) : [];
  const { ustleri } = await emirAilesi(db, [...new Set([...ustLotunda.map((x) => x.emirId), ...ayrilanlar.map((r) => r.uretimEmriId)])]);
  return acilisPaylari({
    satirlar: satirlar.map((x) => ({ ...yeri(x), lotEmriId: x.uretimEmriId, miktar: binde(x.miktar) })),
    bolme: (c?.dagitilan ?? []).map(({ yer, pay }) => ({ ...yeri({ ...yer, kaliteDurumu: 'serbest' }), emirId: pay.uretimEmriId, miktar: pay.miktar })),
    sartli: sartliSatirlar.flatMap((x) => (sartli.satirda(x) ?? []).map((y) => ({ ...yeri(x), emirId: y.anaEmirId, miktar: y.duran }))),
    ustLotunda, artanlar: (y) => duranlar({ ...y, malzemeId, kaliteDurumu: y.kaliteDurumu as 'serbest' | 'sartli' }).filter((a) => kapali(a.emirId)),
    gizlenenler, eksiler, eksililerinNetleri: netler.map((n) => ({ ...yeri({ ...n, kaliteDurumu: 'serbest' }), emirId: n.uretimEmriId, miktar: binde(n.net) })),
    kapaliKaliteNetleri: kapaliKaliteNetleri.map((n) => ({ ...yeri(n), emirId: n.uretimEmriId, miktar: binde(n.net) })),
    ayrilanlar: ayrilanlar.map((r) => ({ statuId: r.statuId!, emirId: r.uretimEmriId, miktar: binde(r.miktar) })), ustleri,
  });
}
// Bakiye, ayırma ve hareketler, hesap ile yazma arasında değişmesin diye önce kilitlenir; kilit beklenmez, alınamazsa hata çıkar.
export async function malzemeyiAc(db: Db, malzemeId: number): Promise<void> {
  await paySorgulari.payTablolariniKilitle(db);
  const paylar = await ekrandakiPaylar(db, malzemeId);
  await paySorgulari.payAc(db, malzemeId, paylar.map(({ emirId, miktar, ...y }) => ({ ...y, uretimEmriId: emirId, miktar: bindenMetin(miktar) })));
}
