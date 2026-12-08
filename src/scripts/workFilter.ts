export function initWorkFilter(): void {
    const filterBar = document.querySelector<HTMLElement>('[data-filter-bar]')
    if (!filterBar) return

    const pills = Array.from(filterBar.querySelectorAll<HTMLButtonElement>('[data-filter-group]'))
    const resetBtn = filterBar.querySelector<HTMLButtonElement>('[data-filter-reset]')
    const statusEl = filterBar.querySelector<HTMLElement>('[data-filter-status]')

    const items = Array.from(document.querySelectorAll<HTMLElement>('[data-work-item]'))
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-section-block]'))
    const emptyState = document.querySelector<HTMLElement>('[data-filter-empty]')

    const activeTypes = new Set<string>()
    const activeDomains = new Set<string>()

    const notifyObstaclesChanged = (): void => {
        window.dispatchEvent(new CustomEvent('obstacles-changed'))
    }

    const applyFilters = (): void => {
        const hasFilters = activeTypes.size > 0 || activeDomains.size > 0
        const sectionCounts: Record<string, number> = {}
        let totalVisible = 0

        for (const item of items) {
            const itemType = item.dataset.type ?? ''
            const itemDomains = (item.dataset.domains ?? '').split(',').filter(Boolean)

            const matchesType = activeTypes.size === 0 || activeTypes.has(itemType)
            const matchesDomain =
                activeDomains.size === 0 || itemDomains.some((d) => activeDomains.has(d))
            const visible = matchesType && matchesDomain

            item.classList.toggle('hidden', !visible)

            if (visible) {
                totalVisible++
                const sec = item.dataset.section ?? ''
                sectionCounts[sec] = (sectionCounts[sec] ?? 0) + 1
            }
        }

        if (statusEl) {
            statusEl.textContent = hasFilters ? `${totalVisible}/${items.length}` : `${items.length}`
        }

        if (resetBtn) {
            resetBtn.classList.toggle('hidden', !hasFilters)
        }

        for (const section of sections) {
            const key = section.dataset.sectionBlock ?? ''
            section.classList.toggle('hidden', (sectionCounts[key] ?? 0) === 0)
        }

        if (emptyState) {
            emptyState.classList.toggle('hidden', totalVisible > 0)
        }

        notifyObstaclesChanged()
    }

    for (const pill of pills) {
        pill.addEventListener('click', () => {
            const group = pill.dataset.filterGroup
            const value = pill.dataset.filterValue
            if (!group || !value) return

            const targetSet = group === 'type' ? activeTypes : activeDomains
            if (targetSet.has(value)) {
                targetSet.delete(value)
                pill.setAttribute('aria-pressed', 'false')
            } else {
                targetSet.add(value)
                pill.setAttribute('aria-pressed', 'true')
            }

            applyFilters()
        })
    }

    resetBtn?.addEventListener('click', () => {
        activeTypes.clear()
        activeDomains.clear()
        for (const pill of pills) {
            pill.setAttribute('aria-pressed', 'false')
        }
        applyFilters()
    })
}
