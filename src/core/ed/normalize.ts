// Conversion des réponses brutes d'EcoleDirecte vers les modèles de src/shared/types.ts.
// Tout est écrit de façon défensive : l'API n'est pas documentée officiellement et des champs
// peuvent manquer selon l'établissement.

import type {
  Account,
  Attachment,
  Contact,
  DayEntry,
  Grade,
  GradesData,
  HomeworkSummary,
  Lesson,
  MessageDetail,
  MessageFolder,
  MessageSummary,
  Period,
  SchoolLifeEvent,
  SchoolLifeKind,
  SubjectAverage
} from '../../shared/types'
import { prettySubject } from '../../shared/subjects'
import { decodeBase64Text, type RawAccount } from './client'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any

export function schoolYearFor(date = new Date()): string {
  const y = date.getFullYear()
  return date.getMonth() >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}`
}

export function normalizeAccount(raw: RawAccount, identifiant: string): Account {
  return {
    id: raw.id,
    identifiant: raw.identifiant || identifiant,
    prenom: raw.prenom ?? '',
    nom: raw.nom ?? '',
    classe: raw.profile?.classe?.libelle ?? '',
    classeId: raw.profile?.classe?.id,
    etablissement: raw.nomEtablissement || raw.profile?.nomEtablissement || '',
    anneeScolaire: raw.anneeScolaireCourante || schoolYearFor(),
    photoUrl: raw.profile?.photo || undefined,
    modules: (raw.modules ?? []).filter((m) => m.enable).map((m) => m.code)
  }
}

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const s = String(v).replace(',', '.').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

function cleanTeacher(s: unknown): string {
  return String(s ?? '')
    .replace(/^\s*par\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function attachments(list: Raw, fallbackType: string): Attachment[] {
  if (!Array.isArray(list)) return []
  return list
    .filter((d) => d && d.id !== undefined)
    .map((d) => ({
      id: Number(d.id),
      name: String(d.libelle ?? d.nom ?? 'Fichier'),
      type: String(d.type || fallbackType),
      size: num(d.taille) ?? undefined
    }))
}

/** EcoleDirecte renvoie « AAAA-MM-JJ HH:mm[:ss] » ; on passe au format ISO local. */
function isoLocal(s: unknown): string {
  return String(s ?? '').trim().replace(' ', 'T')
}

// ------------------------------------------------------------------ Devoirs

export function normalizeUpcoming(data: Raw): HomeworkSummary[] {
  const out: HomeworkSummary[] = []
  if (!data || typeof data !== 'object') return out
  for (const [date, items] of Object.entries<Raw>(data)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(items)) continue
    for (const it of items) {
      if (it?.idDevoir === undefined) continue
      out.push({
        id: Number(it.idDevoir),
        date,
        subject: prettySubject(it.matiere),
        subjectCode: String(it.codeMatiere ?? ''),
        givenOn: String(it.donneLe ?? ''),
        done: !!it.effectue,
        isTest: !!it.interrogation,
        onlineSubmission: !!it.rendreEnLigne,
        hasDocuments: !!it.documentsAFaire
      })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.subject.localeCompare(b.subject))
}

export function normalizeDay(data: Raw, requestedDate: string): DayEntry[] {
  const date = String(data?.date ?? requestedDate)
  const matieres: Raw[] = Array.isArray(data?.matieres) ? data.matieres : []
  return matieres.map((m) => {
    const aFaire = m.aFaire
    const seance = m.contenuDeSeance ?? aFaire?.contenuDeSeance
    const entry: DayEntry = {
      date,
      subject: prettySubject(m.matiere ?? m.entityLibelle),
      subjectCode: String(m.codeMatiere ?? ''),
      teacher: cleanTeacher(m.nomProf),
      isTest: !!m.interrogation
    }
    if (aFaire && aFaire.idDevoir !== undefined) {
      entry.homework = {
        id: Number(aFaire.idDevoir),
        html: decodeBase64Text(aFaire.contenu ?? ''),
        givenOn: String(aFaire.donneLe ?? ''),
        done: !!aFaire.effectue,
        onlineSubmission: !!aFaire.rendreEnLigne,
        attachments: attachments(aFaire.documents, 'FICHIER_CDT')
      }
    }
    const seanceHtml = decodeBase64Text(seance?.contenu ?? '')
    const seanceDocs = attachments(seance?.documents, 'FICHIER_CDT')
    if (seanceHtml.trim() || seanceDocs.length) entry.session = { html: seanceHtml, attachments: seanceDocs }
    return entry
  })
}

// ---------------------------------------------------------- Emploi du temps

export function normalizeLessons(data: Raw): Lesson[] {
  if (!Array.isArray(data)) return []
  return data
    .filter((c) => c?.start_date && c?.end_date)
    .map((c) => ({
      id: Number(c.id),
      subject:
        c.typeCours === 'CONGE' && !String(c.matiere || c.text || '').trim()
          ? 'Congé'
          : prettySubject(c.matiere || c.text),
      subjectCode: String(c.codeMatiere ?? ''),
      start: isoLocal(c.start_date),
      end: isoLocal(c.end_date),
      teacher: cleanTeacher(c.prof),
      // « <L INFO>L 2308 - Info » : on retire les balises entre chevrons.
      room: String(c.salle ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
      group: String(c.groupe || c.classe || '').trim(),
      type: String(c.typeCours ?? 'COURS'),
      color: typeof c.color === 'string' ? c.color : undefined,
      cancelled: !!c.isAnnule,
      modified: !!c.isModifie,
      exempted: !!c.dispense,
      hasHomework: !!c.devoirAFaire,
      hasSessionContent: !!c.contenuDeSeance
    }))
    .sort((a, b) => a.start.localeCompare(b.start))
}

// -------------------------------------------------------------------- Notes

export function normalizeGrades(data: Raw): GradesData {
  const grades: Grade[] = (Array.isArray(data?.notes) ? data.notes : []).map((n: Raw, i: number) => ({
    id: String(n.id ?? `${n.codePeriode}-${n.codeMatiere}-${n.date}-${i}`),
    title: String(n.devoir ?? '').trim() || 'Évaluation',
    subject: prettySubject(n.libelleMatiere ?? n.codeMatiere),
    subjectCode: String(n.codeMatiere ?? ''),
    subSubjectCode: n.codeSousMatiere ? String(n.codeSousMatiere) : undefined,
    period: String(n.codePeriode ?? ''),
    type: String(n.typeDevoir ?? ''),
    date: String(n.date ?? ''),
    enteredOn: String(n.dateSaisie ?? n.date ?? ''),
    value: n.enLettre ? null : num(n.valeur),
    raw: String(n.valeur ?? '').trim(),
    outOf: num(n.noteSur) ?? 20,
    coef: num(n.coef) ?? 1,
    classAvg: num(n.moyenneClasse),
    classMin: num(n.minClasse),
    classMax: num(n.maxClasse),
    notSignificant: !!n.nonSignificatif,
    comment: n.commentaire ? String(n.commentaire) : undefined
  }))

  const periods: Period[] = (Array.isArray(data?.periodes) ? data.periodes : []).map((p: Raw) => {
    const ens = p.ensembleMatieres ?? {}
    const disciplines: Raw[] = Array.isArray(ens.disciplines) ? ens.disciplines : []
    const subjects: SubjectAverage[] = disciplines
      .filter((d) => !d.groupeMatiere && !d.sousMatiere)
      .map((d) => ({
        code: String(d.codeMatiere ?? ''),
        name: prettySubject(d.discipline ?? d.codeMatiere),
        teachers: Array.isArray(d.professeurs) ? d.professeurs.map((t: Raw) => cleanTeacher(t.nom)).filter(Boolean) : [],
        coef: num(d.coef) ?? 1,
        average: num(d.moyenne),
        classAverage: num(d.moyenneClasse),
        min: num(d.moyenneMin),
        max: num(d.moyenneMax),
        rank: num(d.rang) ?? undefined,
        appreciation: Array.isArray(d.appreciations)
          ? d.appreciations.map((a: Raw) => decodeBase64Text(a?.appreciation ?? '')).filter(Boolean).join('\n') || undefined
          : undefined
      }))
    return {
      code: String(p.codePeriode ?? p.idPeriode ?? ''),
      name: String(p.periode ?? 'Période'),
      start: String(p.dateDebut ?? ''),
      end: String(p.dateFin ?? ''),
      closed: !!p.cloture,
      annual: !!p.annuel,
      generalAverage: num(ens.moyenneGenerale),
      classGeneralAverage: num(ens.moyenneClasse),
      subjects
    }
  })

  const param = data?.parametrage ?? {}
  return {
    periods,
    grades,
    averagesPublished: param.moyenneEleve !== false && param.moyenneEleveDansNotes !== false
  }
}

// --------------------------------------------------------------- Messagerie

function personName(p: Raw): string {
  if (!p) return ''
  if (p.name) return String(p.name).trim()
  return [p.civilite, p.prenom, p.particule, p.nom].filter(Boolean).join(' ').trim()
}

function messageSummary(m: Raw, folder: MessageFolder): MessageSummary {
  return {
    id: Number(m.id),
    folder,
    subject: String(m.subject ?? '').trim() || '(sans objet)',
    date: isoLocal(m.date),
    read: folder !== 'received' || !!m.read,
    from: personName(m.from),
    to: Array.isArray(m.to) ? m.to.map(personName).filter(Boolean) : [],
    hasFiles: Array.isArray(m.files) && m.files.length > 0
  }
}

export function normalizeMessages(data: Raw, folder: MessageFolder): MessageSummary[] {
  const box = data?.messages ?? {}
  const list: Raw[] = Array.isArray(box[folder]) ? box[folder] : []
  return list.filter((m) => m?.id !== undefined).map((m) => messageSummary(m, folder))
}

export function normalizeMessage(data: Raw, folder: MessageFolder): MessageDetail {
  const from = data?.from
  const sender: Contact | undefined =
    from && from.id !== undefined && from.role
      ? {
          id: Number(from.id),
          type: String(from.role),
          name: personName(from),
          raw: {
            id: Number(from.id),
            type: String(from.role),
            nom: from.nom ?? '',
            prenom: from.prenom ?? '',
            civilite: from.civilite ?? '',
            particule: from.particule ?? '',
            fonctionPersonnel: from.fonctionPersonnel ?? ''
          }
        }
      : undefined
  return {
    ...messageSummary(data, folder),
    read: true,
    html: decodeBase64Text(data?.content ?? ''),
    attachments: attachments(data?.files, 'PIECE_JOINTE'),
    sender,
    canReply: folder !== 'sent' && data?.canAnswer !== false && !!sender
  }
}

/** Liste de destinataires renvoyée par messagerie/contacts/… */
export function normalizeContacts(data: Raw, fallbackType: string): Contact[] {
  const list: Raw[] = Array.isArray(data?.contacts) ? data.contacts : Array.isArray(data) ? data : []
  return list
    .filter((c) => c && c.id !== undefined)
    .map((c) => {
      const matiere = Array.isArray(c.matieres)
        ? c.matieres.map((m: Raw) => m?.libelle ?? m).filter((x: unknown) => typeof x === 'string').join(', ')
        : typeof c.matiere === 'string'
          ? c.matiere
          : ''
      const fonction = typeof c.fonction === 'object' && c.fonction ? String(c.fonction.libelle ?? '') : ''
      return {
        id: Number(c.id),
        type: String(c.type || fallbackType),
        name: personName(c),
        subject: (matiere || fonction) ? prettySubjectOrRaw(matiere, fonction) : undefined,
        isPP: !!c.isPP,
        raw: c as Record<string, unknown>
      }
    })
}

function prettySubjectOrRaw(matiere: string, fonction: string): string {
  if (fonction && !matiere) return fonction
  return matiere
    .split(/,\s*/)
    .map((m) => prettySubject(m))
    .join(', ')
}

// ------------------------------------------------------------ Vie scolaire

function kindOf(type: string): SchoolLifeKind {
  const t = type.toLowerCase()
  if (t.includes('absence')) return 'absence'
  if (t.includes('retard')) return 'retard'
  if (t.includes('encourag') || t.includes('félicit') || t.includes('felicit')) return 'encouragement'
  if (t.includes('dispense')) return 'dispense'
  if (t.includes('punition') || t.includes('sanction') || t.includes('exclusion') || t.includes('retenue'))
    return 'sanction'
  return 'autre'
}

export function normalizeSchoolLife(data: Raw): SchoolLifeEvent[] {
  const groups: Raw[][] = [
    data?.absencesRetards,
    data?.sanctionsEncouragements,
    data?.dispenses
  ].filter(Array.isArray)
  const out: SchoolLifeEvent[] = []
  for (const group of groups) {
    for (const e of group) {
      const type = String(e.typeElement ?? e.type ?? '')
      out.push({
        id: `${type}-${e.id ?? out.length}`,
        kind: kindOf(type),
        date: String(e.date ?? '').slice(0, 10),
        label: String(e.libelle ?? type).trim(),
        when: String(e.displayDate ?? '').trim(),
        reason: String(e.motif ?? '').trim(),
        justified: e.justifie === undefined ? null : !!e.justifie,
        comment: String(e.commentaire ?? '').trim()
      })
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date))
}
