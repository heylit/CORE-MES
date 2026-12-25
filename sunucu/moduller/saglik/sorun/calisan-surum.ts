import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ayarOku } from '#cekirdek/ayar.ts';
import type { Db } from '#cekirdek/db.ts';
import { calisanYayinOku } from '../../ayarlar/disari.ts';
import { commitSec } from '../kurallar.ts';
import { gitCommitOku } from '../servis.ts';
import { COMMIT_LISTESI_DOSYASI, commitListesiCoz } from './kurallar.ts';
import type { CalisanSurum } from './kurallar.ts';
import { surumAc } from './sorgular.ts';

const KOK = fileURLToPath(new URL('../../../../', import.meta.url));

export type SurumBilgisi = Omit<CalisanSurum, 'ilkAcilis'>;

export async function surumBilgisiOku(kok: string = KOK, bilinen: () => Promise<string | null> = async () => commitSec(await gitCommitOku(), ayarOku().commit)): Promise<SurumBilgisi> {
  const liste = await readFile(path.join(kok, COMMIT_LISTESI_DOSYASI), 'utf8').catch(() => null);
  const commitler = liste === null ? null : commitListesiCoz(liste);
  // Listenin ilki paketin kendi commit'idir: sunucuda git ve ortam değişkeni yokken sürüm yine bilinir.
  const commit = await bilinen() ?? commitler?.values().next().value ?? null;
  return {
    commit, yayin: await calisanYayinOku().catch(() => null),
    // Başka sürümün listesi bu sürümü anlatmaz.
    commitler: commitler !== null && commit !== null && commitler.has(commit) ? commitler : null,
  };
}

export async function calisanSurumuAc(db: Db, b: SurumBilgisi, acilis: Date): Promise<CalisanSurum> {
  return { ...b, ilkAcilis: b.commit === null ? null : await surumAc(db, b.commit, b.yayin, acilis) };
}
