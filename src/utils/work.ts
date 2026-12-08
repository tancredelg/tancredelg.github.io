import type { CollectionEntry } from 'astro:content'

export type WorkEntry = CollectionEntry<'work'>
export type WorkLinks = NonNullable<WorkEntry['data']['links']>
export type WorkLinkKey = keyof WorkLinks

const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
] as const

const workVideos = import.meta.glob<string>('../assets/work/*.mp4', {
    eager: true,
    import: 'default',
})

export function resolveWorkVideo(filename?: string): string | undefined {
    if (!filename) return undefined
    const key = `../assets/work/${filename}`
    const resolved = workVideos[key]
    if (!resolved) {
        throw new Error(
            `Work video "${filename}" not found in src/assets/work/. Available: ${Object.keys(workVideos).join(', ')}`,
        )
    }
    return resolved
}

function formatYearMonth(ym: string): string {
    const [year, monthStr] = ym.split('-')
    const monthIndex = Number(monthStr) - 1
    const month = MONTHS[monthIndex] ?? monthStr
    return `${month} ${year}`
}

export function formatWorkDateRange(data: WorkEntry['data']): string {
    if (data.dateLabel) return data.dateLabel
    const start = formatYearMonth(data.startDate)
    if (!data.endDate) return `${start} – Present`
    if (data.endDate === data.startDate) return start
    return `${start} – ${formatYearMonth(data.endDate)}`
}

export function formatWorkYear(data: WorkEntry['data']): string {
    const startYear = data.startDate.slice(0, 4)
    if (!data.endDate) return `${startYear}–`
    const endYear = data.endDate.slice(0, 4)
    return startYear === endYear ? startYear : `${startYear}–${endYear.slice(2)}`
}

export function sortWorkEntries(entries: WorkEntry[]): WorkEntry[] {
    return [...entries].sort((a, b) => {
        const orderA = a.data.order ?? Number.POSITIVE_INFINITY
        const orderB = b.data.order ?? Number.POSITIVE_INFINITY
        if (orderA !== orderB) return orderA - orderB
        const endA = a.data.endDate ?? '9999-99'
        const endB = b.data.endDate ?? '9999-99'
        if (endA !== endB) return endB.localeCompare(endA)
        return b.data.startDate.localeCompare(a.data.startDate)
    })
}

export interface NormalizedLink {
    key: WorkLinkKey
    label: string
    href: string
}

const LINK_LABELS: Record<WorkLinkKey, string> = {
    paper: 'Paper',
    code: 'Code',
    demo: 'Demo',
    video: 'Video',
    poster: 'Poster',
    report: 'Report',
    website: 'Website',
}

const LINK_ORDER: WorkLinkKey[] = ['paper', 'code', 'demo', 'video', 'poster', 'report', 'website']

export function getWorkLinks(links?: WorkLinks): NormalizedLink[] {
    if (!links) return []
    const result: NormalizedLink[] = []
    for (const key of LINK_ORDER) {
        const href = links[key]
        if (href) {
            result.push({ key, label: LINK_LABELS[key], href })
        }
    }
    return result
}
