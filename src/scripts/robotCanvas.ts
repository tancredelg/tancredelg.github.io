type Archetype = 'mpc' | 'lidar' | 'swarm' | 'r2d2'

interface Rect {
    left: number
    top: number
    right: number
    bottom: number
}

interface Vec2 {
    x: number
    y: number
}

interface LidarHit {
    x: number
    y: number
    life: number
}

interface DroneAgent {
    x: number
    y: number
    vx: number
    vy: number
    ax: number
    ay: number
    heading: number
    rotorPhase: number
    orbitOffset: number
    orbitRadius: number
    path: Vec2[]
    lastPlanAt: number
    lastGoal: Vec2
    trail: Vec2[]
}

interface RRTNode {
    x: number
    y: number
    parent: number
    cost: number
}

const ARCHETYPES: readonly Archetype[] = ['mpc', 'lidar', 'swarm', 'r2d2']
const MIN_VIEWPORT_WIDTH = 768
const OBSTACLE_PAD = 12
const HARD_PAD = 8

function clamp(v: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, v))
}

function normalizeAngle(a: number): number {
    let angle = a
    while (angle > Math.PI) angle -= Math.PI * 2
    while (angle < -Math.PI) angle += Math.PI * 2
    return angle
}

function pointInRect(x: number, y: number, r: Rect, pad = 0): boolean {
    return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad
}

function isInsideAny(x: number, y: number, obstacles: Rect[], pad = 0): boolean {
    for (const r of obstacles) {
        if (pointInRect(x, y, r, pad)) return true
    }
    return false
}

function minDistToObstacles(x: number, y: number, obstacles: Rect[], w: number, h: number): number {
    let minD = Math.min(x, w - x, y, h - y)
    for (const r of obstacles) {
        const cx = clamp(x, r.left, r.right)
        const cy = clamp(y, r.top, r.bottom)
        const dx = x - cx
        const dy = y - cy
        const d =
            dx === 0 && dy === 0
                ? -Math.min(x - r.left, r.right - x, y - r.top, r.bottom - y)
                : Math.hypot(dx, dy)
        if (d < minD) minD = d
    }
    return minD
}

function pushOutsideRects(
    x: number,
    y: number,
    obstacles: Rect[],
    pad: number,
    w: number,
    h: number,
): Vec2 {
    let px = clamp(x, 14, w - 14)
    let py = clamp(y, 14, h - 14)

    for (let iter = 0; iter < 3; iter++) {
        let moved = false
        for (const r of obstacles) {
            const left = r.left - pad
            const right = r.right + pad
            const top = r.top - pad
            const bottom = r.bottom + pad
            if (px > left && px < right && py > top && py < bottom) {
                const dLeft = px - left
                const dRight = right - px
                const dTop = py - top
                const dBottom = bottom - py
                const m = Math.min(dLeft, dRight, dTop, dBottom)
                if (m === dLeft) px = left - 0.5
                else if (m === dRight) px = right + 0.5
                else if (m === dTop) py = top - 0.5
                else py = bottom + 0.5
                moved = true
            }
        }
        px = clamp(px, 14, w - 14)
        py = clamp(py, 14, h - 14)
        if (!moved) break
    }

    return { x: px, y: py }
}

/** Exact 2D segment vs padded AABB intersection (slab test) */
function segmentIntersectsRect(a: Vec2, b: Vec2, r: Rect, pad: number): boolean {
    const left = r.left - pad
    const right = r.right + pad
    const top = r.top - pad
    const bottom = r.bottom + pad

    const dx = b.x - a.x
    const dy = b.y - a.y

    let tmin = 0
    let tmax = 1

    if (Math.abs(dx) < 1e-6) {
        if (a.x < left || a.x > right) return false
    } else {
        const inv = 1 / dx
        let t1 = (left - a.x) * inv
        let t2 = (right - a.x) * inv
        if (t1 > t2) [t1, t2] = [t2, t1]
        tmin = Math.max(tmin, t1)
        tmax = Math.min(tmax, t2)
        if (tmin > tmax) return false
    }

    if (Math.abs(dy) < 1e-6) {
        if (a.y < top || a.y > bottom) return false
    } else {
        const inv = 1 / dy
        let t1 = (top - a.y) * inv
        let t2 = (bottom - a.y) * inv
        if (t1 > t2) [t1, t2] = [t2, t1]
        tmin = Math.max(tmin, t1)
        tmax = Math.min(tmax, t2)
        if (tmin > tmax) return false
    }

    return tmax >= 0 && tmin <= 1
}

function hasLineOfSight(a: Vec2, b: Vec2, obstacles: Rect[], pad: number): boolean {
    for (const r of obstacles) {
        if (segmentIntersectsRect(a, b, r, pad)) return false
    }
    return true
}

function filletPath(pts: Vec2[], radius = 16): Vec2[] {
    if (pts.length <= 2) return pts
    const out: Vec2[] = [pts[0]]

    for (let i = 1; i < pts.length - 1; i++) {
        const prev = pts[i - 1]
        const curr = pts[i]
        const next = pts[i + 1]

        const v1x = prev.x - curr.x
        const v1y = prev.y - curr.y
        const v2x = next.x - curr.x
        const v2y = next.y - curr.y
        const d1 = Math.hypot(v1x, v1y)
        const d2 = Math.hypot(v2x, v2y)

        if (d1 < 5 || d2 < 5) {
            out.push(curr)
            continue
        }

        const r = Math.min(radius, d1 * 0.35, d2 * 0.35)
        const pIn = { x: curr.x + (v1x / d1) * r, y: curr.y + (v1y / d1) * r }
        const pOut = { x: curr.x + (v2x / d2) * r, y: curr.y + (v2y / d2) * r }

        const steps = 3
        for (let s = 0; s <= steps; s++) {
            const t = s / steps
            const omt = 1 - t
            out.push({
                x: omt * omt * pIn.x + 2 * omt * t * curr.x + t * t * pOut.x,
                y: omt * omt * pIn.y + 2 * omt * t * curr.y + t * t * pOut.y,
            })
        }
    }

    out.push(pts[pts.length - 1])
    return out
}

/** Padded Visibility Graph shortest-path planner over the 4 sealed layout islands */
function planVisibilityPath(
    start: Vec2,
    goal: Vec2,
    obstacles: Rect[],
    w: number,
    h: number,
    pad = OBSTACLE_PAD,
): Vec2[] {
    const losPad = Math.max(6, pad - 2)
    const safeStart = pushOutsideRects(start.x, start.y, obstacles, pad, w, h)
    const safeGoal = pushOutsideRects(goal.x, goal.y, obstacles, pad, w, h)

    if (hasLineOfSight(safeStart, safeGoal, obstacles, losPad)) {
        return [safeStart, safeGoal]
    }

    const nodes: Vec2[] = [safeStart, safeGoal]
    for (const r of obstacles) {
        const corners: Vec2[] = [
            { x: r.left - pad, y: r.top - pad },
            { x: r.right + pad, y: r.top - pad },
            { x: r.right + pad, y: r.bottom + pad },
            { x: r.left - pad, y: r.bottom + pad },
        ]
        for (const c of corners) {
            if (c.x < 10 || c.x > w - 10 || c.y < 10 || c.y > h - 10) continue
            if (!isInsideAny(c.x, c.y, obstacles, losPad - 0.5)) {
                nodes.push(c)
            }
        }
    }

    const n = nodes.length
    const gScore = new Float32Array(n).fill(Number.POSITIVE_INFINITY)
    const fScore = new Float32Array(n).fill(Number.POSITIVE_INFINITY)
    const cameFrom = new Int32Array(n).fill(-1)
    const closed = new Uint8Array(n)
    const inOpen = new Uint8Array(n)

    gScore[0] = 0
    fScore[0] = Math.hypot(safeGoal.x - safeStart.x, safeGoal.y - safeStart.y)
    const open: number[] = [0]
    inOpen[0] = 1

    let bestIdx = 0
    let bestH = fScore[0]

    while (open.length > 0) {
        let lowest = 0
        for (let i = 1; i < open.length; i++) {
            if (fScore[open[i]] < fScore[open[lowest]]) lowest = i
        }
        const curr = open[lowest]
        open[lowest] = open[open.length - 1]
        open.pop()
        inOpen[curr] = 0

        if (curr === 1) {
            bestIdx = 1
            break
        }

        closed[curr] = 1
        const a = nodes[curr]

        for (let next = 0; next < n; next++) {
            if (closed[next] || next === curr) continue
            const b = nodes[next]
            const dist = Math.hypot(b.x - a.x, b.y - a.y)
            const tentativeG = gScore[curr] + dist
            if (tentativeG >= gScore[next]) continue
            if (!hasLineOfSight(a, b, obstacles, losPad)) continue

            cameFrom[next] = curr
            gScore[next] = tentativeG
            const hVal = Math.hypot(safeGoal.x - b.x, safeGoal.y - b.y)
            fScore[next] = tentativeG + hVal
            if (hVal < bestH) {
                bestH = hVal
                bestIdx = next
            }
            if (!inOpen[next]) {
                open.push(next)
                inOpen[next] = 1
            }
        }
    }

    const raw: Vec2[] = []
    let cur = bestIdx
    while (cur !== -1) {
        raw.push(nodes[cur])
        if (cur === 0) break
        cur = cameFrom[cur]
    }
    raw.reverse()

    return raw.length >= 2 ? filletPath(raw, 15) : [safeStart, safeGoal]
}

function getPathProjection(
    pos: Vec2,
    path: Vec2[],
): { closest: Vec2; tangent: number; signedCrossTrack: number } {
    if (path.length < 2) {
        const p = path[0] ?? pos
        return { closest: p, tangent: 0, signedCrossTrack: 0 }
    }

    let bestDistSq = Number.POSITIVE_INFINITY
    let bestClosest = path[0]
    let bestTangent = 0
    let bestCross = 0

    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i]
        const b = path[i + 1]
        const abx = b.x - a.x
        const aby = b.y - a.y
        const lenSq = abx * abx + aby * aby
        const t = lenSq > 1e-6 ? clamp(((pos.x - a.x) * abx + (pos.y - a.y) * aby) / lenSq, 0, 1) : 0
        const px = a.x + abx * t
        const py = a.y + aby * t
        const dSq = (pos.x - px) ** 2 + (pos.y - py) ** 2
        if (dSq < bestDistSq) {
            bestDistSq = dSq
            bestClosest = { x: px, y: py }
            bestTangent = Math.atan2(aby, abx)
            const len = Math.sqrt(lenSq) || 1
            // Signed perpendicular distance: positive when robot is to the right of path tangent
            bestCross = ((pos.x - px) * -aby + (pos.y - py) * abx) / len
        }
    }

    return { closest: bestClosest, tangent: bestTangent, signedCrossTrack: bestCross }
}

function getLookaheadPoint(
    pos: Vec2,
    path: Vec2[],
    lookDist: number,
    fallback: Vec2,
): { point: Vec2; tangent: number } {
    if (path.length === 0) {
        return { point: fallback, tangent: Math.atan2(fallback.y - pos.y, fallback.x - pos.x) }
    }
    if (path.length === 1) {
        return { point: path[0], tangent: Math.atan2(path[0].y - pos.y, path[0].x - pos.x) }
    }

    let bestSeg = 0
    let bestT = 0
    let bestDistSq = Number.POSITIVE_INFINITY

    for (let i = 0; i < path.length - 1; i++) {
        const a = path[i]
        const b = path[i + 1]
        const abx = b.x - a.x
        const aby = b.y - a.y
        const lenSq = abx * abx + aby * aby
        const t = lenSq > 1e-6 ? clamp(((pos.x - a.x) * abx + (pos.y - a.y) * aby) / lenSq, 0, 1) : 0
        const px = a.x + abx * t
        const py = a.y + aby * t
        const dSq = (pos.x - px) ** 2 + (pos.y - py) ** 2
        if (dSq < bestDistSq) {
            bestDistSq = dSq
            bestSeg = i
            bestT = t
        }
    }

    let remaining = lookDist
    let curX = path[bestSeg].x + (path[bestSeg + 1].x - path[bestSeg].x) * bestT
    let curY = path[bestSeg].y + (path[bestSeg + 1].y - path[bestSeg].y) * bestT

    for (let i = bestSeg; i < path.length - 1; i++) {
        const next = path[i + 1]
        const segDist = Math.hypot(next.x - curX, next.y - curY)
        if (segDist >= remaining && segDist > 1e-5) {
            const frac = remaining / segDist
            return {
                point: { x: curX + (next.x - curX) * frac, y: curY + (next.y - curY) * frac },
                tangent: Math.atan2(next.y - curY, next.x - curX),
            }
        }
        remaining -= segDist
        curX = next.x
        curY = next.y
    }

    const last = path[path.length - 1]
    const prev = path[path.length - 2]
    return {
        point: last,
        tangent: Math.atan2(last.y - prev.y, last.x - prev.x),
    }
}

function buildPatrolRoute(obstacles: Rect[], w: number, h: number): Vec2[] {
    const bio = obstacles[0]
    const edu = obstacles[1]
    const gutterX = bio ? Math.min(bio.right + 24, w * 0.42) : w * 0.35
    const leftX = Math.max(22, bio ? bio.left * 0.5 : 32)
    const rightX = Math.min(w - 22, w - leftX)
    const bioEduMidY = bio && edu ? (bio.bottom + edu.top) * 0.5 : h * 0.56

    const raw: Vec2[] = [
        { x: gutterX, y: h * 0.2 },
        { x: gutterX, y: bioEduMidY },
        { x: leftX, y: bioEduMidY },
        { x: leftX, y: h * 0.84 },
        { x: gutterX, y: h * 0.84 },
        { x: rightX, y: h * 0.84 },
        { x: rightX, y: h * 0.5 },
        { x: rightX, y: h * 0.2 },
        { x: w * 0.54, y: 18 },
        { x: leftX, y: h * 0.22 },
    ]

    const route = raw
        .map((p) => pushOutsideRects(p.x, p.y, obstacles, OBSTACLE_PAD + 2, w, h))
        .filter((p) => !isInsideAny(p.x, p.y, obstacles, OBSTACLE_PAD - 2))

    return route.length > 0 ? route : [{ x: 28, y: 28 }, { x: w - 28, y: h - 28 }]
}

function rayRectHit(
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    r: Rect,
    maxDist: number,
): number | null {
    const invX = dx !== 0 ? 1 / dx : Number.POSITIVE_INFINITY
    const invY = dy !== 0 ? 1 / dy : Number.POSITIVE_INFINITY

    const t1 = (r.left - ox) * invX
    const t2 = (r.right - ox) * invX
    const t3 = (r.top - oy) * invY
    const t4 = (r.bottom - oy) * invY

    const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4))
    const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4))

    if (tmax < 0 || tmin > tmax || tmin > maxDist) return null
    return tmin >= 0 ? tmin : null
}

function computeSoftRepulsion(x: number, y: number, obstacles: Rect[], influence: number): Vec2 {
    let fx = 0
    let fy = 0

    for (const r of obstacles) {
        const cx = clamp(x, r.left, r.right)
        const cy = clamp(y, r.top, r.bottom)
        let dx = x - cx
        let dy = y - cy
        let dist = Math.hypot(dx, dy)

        if (dist < 0.001) {
            const centerX = (r.left + r.right) * 0.5
            const centerY = (r.top + r.bottom) * 0.5
            dx = x - centerX || 1
            dy = y - centerY
            dist = Math.hypot(dx, dy) || 1
        }

        if (dist < influence) {
            const strength = ((influence - dist) / influence) ** 2
            fx += (dx / dist) * strength
            fy += (dy / dist) * strength
        }
    }

    return { x: fx, y: fy }
}

function getInitialArchetype(): Archetype {
    const param = new URLSearchParams(window.location.search).get('robot')
    if (param === 'planner' || param === 'mpc') return 'mpc'
    if (param === 'lidar' || param === 'swarm' || param === 'r2d2') return param
    return ARCHETYPES[Math.floor(Math.random() * ARCHETYPES.length)]
}

export function initRobotCanvas(): void {
    const canvas = document.getElementById('robot-canvas') as HTMLCanvasElement | null
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const controlEl = document.getElementById('robot-control')
    const cycleBtn = controlEl?.querySelector<HTMLButtonElement>('[data-robot-cycle]')
    const toggleBtn = controlEl?.querySelector<HTMLButtonElement>('[data-robot-toggle]')
    const labelEl = controlEl?.querySelector<HTMLElement>('[data-robot-label]')
    const dotEl = controlEl?.querySelector<HTMLElement>('[data-robot-dot]')
    const scrollClipEl = document.querySelector<HTMLElement>('[data-scroll-clip]')

    const touchOnlyQuery = window.matchMedia('(hover: none) and (pointer: coarse)')

    let archetype: Archetype = getInitialArchetype()
    let userPaused = sessionStorage.getItem('robot-paused') === '1'

    const canDisplay = (): boolean =>
        !touchOnlyQuery.matches && window.innerWidth >= MIN_VIEWPORT_WIDTH

    const shouldAnimate = (): boolean => canDisplay() && !userPaused

    let width = window.innerWidth
    let height = window.innerHeight
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let obstacles: Rect[] = []
    let patrolRoute: Vec2[] = []
    let patrolIdx = 0
    let patrolSwitchAt = 0
    let rafId: number | null = null
    let lastTime = 0
    let elapsed = 0

    const pointer = {
        x: width * 0.5,
        y: height * 0.4,
        onBackground: false,
        lastMove: -999,
    }

    let pinnedTarget: { x: number; y: number; setAt: number } | null = null
    let activeTarget: { pos: Vec2; kind: 'cursor' | 'pinned' | 'patrol' } = {
        pos: { x: width * 0.5, y: height * 0.4 },
        kind: 'patrol',
    }

    // Mode 1: Sampling-MPC Ackermann Car (true non-holonomic bicycle rollouts)
    const car = {
        x: 40,
        y: 120,
        heading: Math.PI * 0.5,
        steerAngle: 0,
        speed: 0,
        turnDir: 1 as -1 | 1,
        path: [] as Vec2[],
        rollouts: [] as { pts: Vec2[]; best: boolean; collided: boolean }[],
        trailLeft: [] as Vec2[],
        trailRight: [] as Vec2[],
        lastPlanAt: -10,
        lastGoal: { x: 0, y: 0 },
    }

    // Mode 2: 2D LiDAR Patrol Rover
    const rover = {
        x: 40,
        y: 140,
        vx: 0,
        vy: 0,
        heading: Math.PI * 0.5,
        scanAngle: 0,
        path: [] as Vec2[],
        lastPlanAt: -10,
        lastGoal: { x: 0, y: 0 },
        trail: [] as Vec2[],
        hits: [] as LidarHit[],
    }

    // Mode 3: Quadcopter Drone Swarm (3–5 drones, individual paths + pitch/roll)
    let drones: DroneAgent[] = []

    // Mode 4: R2-D2 Astromech Droid running incremental RRT*
    const r2 = {
        x: 40,
        y: 140,
        vx: 0,
        vy: 0,
        heading: Math.PI * 0.5,
        domeAngle: Math.PI * 0.5,
        nodes: [] as RRTNode[],
        goalNodeIdx: -1,
        path: [] as Vec2[],
        trail: [] as Vec2[],
        treeGoal: { x: 0, y: 0 },
        lastTreeResetAt: -10,
    }

    const updateControlUI = (): void => {
        canvas.dataset.archetype = archetype
        const running = shouldAnimate()
        if (labelEl) {
            if (archetype === 'swarm') labelEl.textContent = `drones (${drones.length})`
            else if (archetype === 'mpc') labelEl.textContent = 'mpc car'
            else if (archetype === 'r2d2') labelEl.textContent = 'r2-d2 · rrt*'
            else labelEl.textContent = 'lidar'
        }
        if (toggleBtn) {
            toggleBtn.textContent = running ? 'pause' : 'play'
        }
        if (dotEl) {
            dotEl.classList.toggle('bg-lime-200', running && archetype !== 'r2d2')
            dotEl.classList.toggle('bg-sky-300', running && archetype === 'r2d2')
            dotEl.classList.toggle('bg-stone-500', !running)
        }
    }

    const refreshObstacles = (): void => {
        const nodes = document.querySelectorAll<HTMLElement>('[data-obstacle]')
        const clipRect = scrollClipEl ? scrollClipEl.getBoundingClientRect() : null
        const next: Rect[] = []

        for (const el of nodes) {
            if (el.offsetParent === null) continue
            const r = el.getBoundingClientRect()
            if (r.width < 4 || r.height < 4) continue

            const left = r.left
            const right = r.right
            let top = r.top
            let bottom = r.bottom

            // Clip section blocks inside the nested scroll feed to the visible scroll viewport
            if (clipRect && scrollClipEl?.contains(el)) {
                top = Math.max(top, clipRect.top)
                bottom = Math.min(bottom, clipRect.bottom)
                if (bottom - top < 8) continue
            }

            if (bottom < -10 || top > height + 10) continue
            next.push({ left, top, right, bottom })
        }

        obstacles = next
        patrolRoute = buildPatrolRoute(obstacles, width, height)
        if (patrolIdx >= patrolRoute.length) patrolIdx = 0
    }

    const resizeCanvas = (): void => {
        width = window.innerWidth
        height = window.innerHeight
        dpr = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.floor(width * dpr)
        canvas.height = Math.floor(height * dpr)
        canvas.style.width = `${width}px`
        canvas.style.height = `${height}px`
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        refreshObstacles()
    }

    const resetRRTTree = (goal: Vec2): void => {
        r2.nodes = [{ x: r2.x, y: r2.y, parent: -1, cost: 0 }]
        r2.goalNodeIdx = -1
        r2.path = []
        r2.treeGoal = { x: goal.x, y: goal.y }
        r2.lastTreeResetAt = elapsed
    }

    const initAgents = (): void => {
        const startPt = patrolRoute[0] ?? { x: 36, y: height * 0.35 }
        patrolIdx = 1 % Math.max(1, patrolRoute.length)
        patrolSwitchAt = elapsed

        const nextPt = patrolRoute[patrolIdx] ?? { x: startPt.x, y: startPt.y + 60 }
        const initHeading = Math.atan2(nextPt.y - startPt.y, nextPt.x - startPt.x)

        car.x = startPt.x
        car.y = startPt.y
        car.heading = initHeading
        car.speed = 0
        car.steerAngle = 0
        car.rollouts = []
        car.trailLeft = []
        car.trailRight = []
        car.path = []
        car.lastPlanAt = -10

        rover.x = startPt.x
        rover.y = startPt.y
        rover.heading = initHeading
        rover.vx = 0
        rover.vy = 0
        rover.path = []
        rover.lastPlanAt = -10
        rover.trail = []
        rover.hits = []

        r2.x = startPt.x
        r2.y = startPt.y
        r2.heading = initHeading
        r2.vx = 0
        r2.vy = 0
        r2.trail = []
        resetRRTTree(patrolRoute[patrolIdx] ?? startPt)

        const count = 3 + Math.floor(Math.random() * 3) // 3 to 5 drones
        drones = Array.from({ length: count }, (_, i) => {
            const base = patrolRoute[i % patrolRoute.length] ?? startPt
            const safe = pushOutsideRects(
                base.x + (i - count * 0.5) * 14,
                base.y + (i - count * 0.5) * 14,
                obstacles,
                OBSTACLE_PAD,
                width,
                height,
            )
            return {
                x: safe.x,
                y: safe.y,
                vx: Math.cos(i * 1.4) * 24,
                vy: Math.sin(i * 1.4) * 24,
                ax: 0,
                ay: 0,
                heading: i * 1.4,
                rotorPhase: Math.random() * Math.PI * 2,
                orbitOffset: (i * Math.PI * 2) / count,
                orbitRadius: 30 + (i % 2) * 10,
                path: [],
                lastPlanAt: -10,
                lastGoal: { x: 0, y: 0 },
                trail: [],
            }
        })
        updateControlUI()
    }

    let pinnedArrivedAt: number | null = null

    const resolveTarget = (agentPos: Vec2): Vec2 => {
        if (pinnedTarget) {
            const dPin = Math.hypot(pinnedTarget.x - agentPos.x, pinnedTarget.y - agentPos.y)
            if (dPin < 24) {
                if (pinnedArrivedAt === null) pinnedArrivedAt = elapsed
            } else {
                pinnedArrivedAt = null
            }

            const timedOut = elapsed - pinnedTarget.setAt > 45
            const restedEnough = pinnedArrivedAt !== null && elapsed - pinnedArrivedAt > 8

            if (timedOut || restedEnough) {
                pinnedTarget = null
                pinnedArrivedAt = null
            } else {
                const safePin = pushOutsideRects(
                    pinnedTarget.x,
                    pinnedTarget.y,
                    obstacles,
                    OBSTACLE_PAD,
                    width,
                    height,
                )
                activeTarget = { pos: safePin, kind: 'pinned' }
                return safePin
            }
        }

        if (pointer.onBackground && elapsed - pointer.lastMove < 12) {
            const safeCur = pushOutsideRects(pointer.x, pointer.y, obstacles, OBSTACLE_PAD, width, height)
            activeTarget = { pos: safeCur, kind: 'cursor' }
            return safeCur
        }

        const wp = patrolRoute[patrolIdx] ?? { x: width * 0.5, y: 20 }
        const dist = Math.hypot(wp.x - agentPos.x, wp.y - agentPos.y)
        if (dist < 32 || elapsed - patrolSwitchAt > 12) {
            patrolIdx = (patrolIdx + 1) % Math.max(1, patrolRoute.length)
            patrolSwitchAt = elapsed
        }
        const nextWp = patrolRoute[patrolIdx] ?? wp
        activeTarget = { pos: nextWp, kind: 'patrol' }
        return nextWp
    }

    const drawTargetMarker = (): void => {
        const { pos, kind } = activeTarget
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.2)
        const rgb = archetype === 'r2d2' ? '125, 196, 255' : '217, 249, 157'

        ctx.save()
        ctx.translate(pos.x, pos.y)

        if (kind === 'cursor' || kind === 'pinned') {
            const r = kind === 'pinned' ? 6.5 + pulse * 2.5 : 8.5 + pulse * 1.5
            ctx.strokeStyle =
                kind === 'pinned'
                    ? `rgba(${rgb}, ${(0.34 + pulse * 0.18).toFixed(3)})`
                    : `rgba(${rgb}, 0.28)`
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.arc(0, 0, r, 0, Math.PI * 2)
            ctx.stroke()

            ctx.fillStyle = `rgba(${rgb}, 0.45)`
            ctx.beginPath()
            ctx.arc(0, 0, 1.8, 0, Math.PI * 2)
            ctx.fill()
        } else {
            ctx.strokeStyle = `rgba(${rgb}, ${(0.12 + pulse * 0.08).toFixed(3)})`
            ctx.lineWidth = 0.9
            ctx.beginPath()
            ctx.arc(0, 0, 4.5 + pulse * 1.5, 0, Math.PI * 2)
            ctx.stroke()

            ctx.fillStyle = `rgba(${rgb}, 0.25)`
            ctx.beginPath()
            ctx.arc(0, 0, 1.5, 0, Math.PI * 2)
            ctx.fill()
        }

        ctx.restore()
    }

    /** Mode 1: Stanley-Feedback Sampling MPC (zero lane oscillation + full reverse corridor tracking) */
    const stepMpcCar = (dt: number): void => {
        const pos = { x: car.x, y: car.y }
        const goal = resolveTarget(pos)
        const goalMoved = Math.hypot(goal.x - car.lastGoal.x, goal.y - car.lastGoal.y)

        if (car.path.length === 0 || goalMoved > 22 || elapsed - car.lastPlanAt > 0.75) {
            car.path = planVisibilityPath(pos, goal, obstacles, width, height, OBSTACLE_PAD)
            car.lastPlanAt = elapsed
            car.lastGoal = goal
        }

        const distToGoal = Math.hypot(goal.x - car.x, goal.y - car.y)
        const carClearance = minDistToObstacles(car.x, car.y, obstacles, width, height)
        const { point: refPt, tangent: refHeading } = getLookaheadPoint(pos, car.path, 96, goal)

        const wheelbase = 10.5
        const maxSteer = 0.84
        const horizonSteps = 14
        const simDt = 0.11
        const maxFwd = distToGoal > 12 ? clamp(distToGoal * 1.15, 0, 74) : 0
        const maxRev = distToGoal > 12 ? -clamp(distToGoal * 0.9, 0, 42) : 0

        // Critically damped Stanley steering law (forward or reverse!)
        const stanleySteer = (x: number, y: number, h: number, speedMag: number, reverse: boolean): number => {
            const { tangent, signedCrossTrack } = getPathProjection({ x, y }, car.path)
            const { point: lp } = getLookaheadPoint({ x, y }, car.path, 26, goal)
            const lookTangent = Math.atan2(lp.y - y, lp.x - x)
            const desiredTangent = normalizeAngle(tangent + normalizeAngle(lookTangent - tangent) * 0.42)

            if (!reverse) {
                const headingErr = normalizeAngle(desiredTangent - h)
                const ctTerm = Math.atan2(1.45 * signedCrossTrack, speedMag + 28)
                return clamp(headingErr + ctTerm, -maxSteer, maxSteer)
            }
            const revHeadingErr = normalizeAngle(desiredTangent - (h + Math.PI))
            const ctTerm = Math.atan2(1.25 * signedCrossTrack, speedMag + 28)
            return clamp(-(revHeadingErr - ctTerm), -maxSteer, maxSteer)
        }

        type Policy =
            | { kind: 'fwd'; bias: number }
            | { kind: 'uturn'; dir: -1 | 1 }
            | { kind: 'rev' }
            | { kind: 'rev3pt'; revSteer: number }
            | { kind: 'stop' }

        const policies: Policy[] = [
            { kind: 'stop' },
            { kind: 'fwd', bias: 0 },
            { kind: 'fwd', bias: -0.22 },
            { kind: 'fwd', bias: 0.22 },
            { kind: 'fwd', bias: -0.45 },
            { kind: 'fwd', bias: 0.45 },
        ]
        if (distToGoal > 12) {
            policies.push({ kind: 'uturn', dir: -1 })
            policies.push({ kind: 'uturn', dir: 1 })
            policies.push({ kind: 'rev' })
            policies.push({ kind: 'rev3pt', revSteer: -maxSteer * 0.9 })
            policies.push({ kind: 'rev3pt', revSteer: maxSteer * 0.9 })
        }

        let bestCost = Number.POSITIVE_INFINITY
        let bestCmd = { steer: 0, speed: 0 }
        let bestTurnDir: -1 | 1 | null = null
        const visRollouts: { pts: Vec2[]; best: boolean; collided: boolean; cost: number }[] = []

        for (const policy of policies) {
            let sx = car.x
            let sy = car.y
            let sh = car.heading
            let sv = car.speed
            let sSteer = car.steerAngle
            const pts: Vec2[] = [{ x: sx, y: sy }]

            let firstSteer = 0
            let firstSpeed = 0
            let collided = false
            let clearanceCost = 0
            let trackCost = 0

            for (let k = 0; k < horizonSteps; k++) {
                let targetSteer = 0
                let targetSpeed = 0

                if (policy.kind === 'stop') {
                    targetSteer = 0
                    targetSpeed = 0
                } else if (policy.kind === 'fwd') {
                    const decay = k < 4 ? 1 - k / 4 : 0
                    targetSteer = clamp(
                        stanleySteer(sx, sy, sh, Math.abs(sv), false) + policy.bias * decay,
                        -maxSteer,
                        maxSteer,
                    )
                    targetSpeed = maxFwd / (1 + Math.abs(targetSteer) * 0.7)
                } else if (policy.kind === 'uturn') {
                    // Clean forward U-turn when open space is available
                    if (k < 6) {
                        targetSteer = policy.dir * maxSteer
                        targetSpeed = maxFwd * 0.65
                    } else {
                        targetSteer = stanleySteer(sx, sy, sh, Math.abs(sv), false)
                        targetSpeed = maxFwd / (1 + Math.abs(targetSteer) * 0.7)
                    }
                } else if (policy.kind === 'rev') {
                    targetSteer = stanleySteer(sx, sy, sh, Math.abs(sv), true)
                    targetSpeed = maxRev / (1 + Math.abs(targetSteer) * 0.5)
                } else {
                    if (k < 5) {
                        targetSteer = policy.revSteer
                        targetSpeed = maxRev
                    } else {
                        targetSteer = stanleySteer(sx, sy, sh, Math.abs(sv), false)
                        targetSpeed = maxFwd / (1 + Math.abs(targetSteer) * 0.7)
                    }
                }

                if (k === 0) {
                    firstSteer = targetSteer
                    firstSpeed = targetSpeed
                }

                sSteer += clamp(targetSteer - sSteer, -5.8 * simDt, 5.8 * simDt)
                sv += (targetSpeed - sv) * Math.min(1, simDt * 5.8)
                sh = normalizeAngle(sh + (sv / wheelbase) * Math.tan(sSteer) * simDt)
                sx += Math.cos(sh) * sv * simDt
                sy += Math.sin(sh) * sv * simDt
                pts.push({ x: sx, y: sy })

                const clr = minDistToObstacles(sx, sy, obstacles, width, height)
                if (clr < 5.8) {
                    collided = true
                    clearanceCost += 3500 + (5.8 - clr) * 250
                } else if (clr < 10.5) {
                    clearanceCost += ((10.5 - clr) / 4.7) ** 2 * 14
                }

                if (k === 5 || k === 10) {
                    trackCost += Math.hypot(sx - refPt.x, sy - refPt.y) * 0.3
                }
            }

            const endDist = Math.hypot(sx - refPt.x, sy - refPt.y)
            const biasCost = policy.kind === 'fwd' ? Math.abs(policy.bias) * 32 : 0
            // Only penalize continuous reverse when genuinely in open space; in narrow gaps, back out cleanly first
            const hasRoomToTurn = carClearance > 22
            const reverseCost =
                policy.kind === 'rev'
                    ? hasRoomToTurn
                        ? 85
                        : 12
                    : policy.kind === 'rev3pt'
                      ? 14
                      : policy.kind === 'uturn'
                        ? 10
                        : 0

            // Break left/right symmetry with turn-direction commitment hysteresis
            const pDir: -1 | 1 | null =
                policy.kind === 'uturn'
                    ? policy.dir
                    : policy.kind === 'rev3pt'
                      ? (policy.revSteer >= 0 ? 1 : -1)
                      : null
            const symmetryBias = pDir === null ? 0 : pDir === car.turnDir ? -14 : 6

            const stopCost = policy.kind === 'stop' && distToGoal > 14 ? 140 : 0
            const endAlign =
                policy.kind === 'rev'
                    ? Math.abs(normalizeAngle(sh + Math.PI - refHeading)) * 10
                    : Math.abs(normalizeAngle(sh - refHeading)) * 12

            const cost =
                endDist * 1.45 +
                trackCost +
                endAlign +
                clearanceCost +
                biasCost +
                reverseCost +
                symmetryBias +
                stopCost

            visRollouts.push({ pts, best: false, collided, cost })

            if (cost < bestCost) {
                bestCost = cost
                bestCmd = { steer: firstSteer, speed: firstSpeed }
                bestTurnDir = pDir
            }
        }

        if (bestTurnDir !== null) {
            car.turnDir = bestTurnDir
        }

        visRollouts.sort((a, b) => a.cost - b.cost)
        if (visRollouts.length > 0) visRollouts[0].best = true
        car.rollouts = visRollouts.slice(0, 4)

        car.steerAngle += clamp(bestCmd.steer - car.steerAngle, -5.8 * dt, 5.8 * dt)
        car.speed += (bestCmd.speed - car.speed) * Math.min(1, dt * 5.8)

        const nextHeading = normalizeAngle(
            car.heading + (car.speed / wheelbase) * Math.tan(car.steerAngle) * dt,
        )
        const nextX = car.x + Math.cos(nextHeading) * car.speed * dt
        const nextY = car.y + Math.sin(nextHeading) * car.speed * dt

        if (minDistToObstacles(nextX, nextY, obstacles, width, height) >= 5.2) {
            car.heading = nextHeading
            car.x = nextX
            car.y = nextY
        } else {
            car.speed *= -0.4
            const safe = pushOutsideRects(car.x, car.y, obstacles, 5.5, width, height)
            car.x = safe.x
            car.y = safe.y
        }

        if (Math.abs(car.speed) > 4) {
            const halfTrack = 4.6
            const nx = -Math.sin(car.heading) * halfTrack
            const ny = Math.cos(car.heading) * halfTrack
            const prev = car.trailLeft[car.trailLeft.length - 1]
            if (!prev || Math.hypot(car.x + nx - prev.x, car.y + ny - prev.y) > 4.5) {
                car.trailLeft.push({ x: car.x + nx, y: car.y + ny })
                car.trailRight.push({ x: car.x - nx, y: car.y - ny })
                if (car.trailLeft.length > 90) {
                    car.trailLeft.shift()
                    car.trailRight.shift()
                }
            }
        }
    }

    const drawMpcCar = (): void => {
        // Faint global visibility-graph reference
        if (car.path.length > 1) {
            ctx.save()
            ctx.beginPath()
            ctx.moveTo(car.x, car.y)
            for (const p of car.path) ctx.lineTo(p.x, p.y)
            ctx.strokeStyle = 'rgba(190, 242, 100, 0.14)'
            ctx.lineWidth = 1
            ctx.setLineDash([3, 7])
            ctx.stroke()
            ctx.setLineDash([])
            ctx.restore()
        }

        // MPC candidate rollout fan (chosen rollout brighter)
        for (let i = car.rollouts.length - 1; i >= 0; i--) {
            const r = car.rollouts[i]
            if (r.pts.length < 2) continue
            ctx.beginPath()
            ctx.moveTo(r.pts[0].x, r.pts[0].y)
            for (let k = 1; k < r.pts.length; k++) ctx.lineTo(r.pts[k].x, r.pts[k].y)
            ctx.strokeStyle = r.best
                ? 'rgba(217, 249, 157, 0.42)'
                : r.collided
                  ? 'rgba(248, 113, 113, 0.12)'
                  : 'rgba(190, 242, 100, 0.13)'
            ctx.lineWidth = r.best ? 1.45 : 0.85
            ctx.stroke()
        }

        // Dual wheel tracks
        for (const trail of [car.trailLeft, car.trailRight]) {
            if (trail.length < 2) continue
            for (let i = 1; i < trail.length; i++) {
                const alpha = (i / trail.length) * 0.2
                ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                ctx.lineWidth = 1
                ctx.beginPath()
                ctx.moveTo(trail[i - 1].x, trail[i - 1].y)
                ctx.lineTo(trail[i].x, trail[i].y)
                ctx.stroke()
            }
        }

        ctx.save()
        ctx.translate(car.x, car.y)
        ctx.rotate(car.heading)

        if (car.speed < -2) {
            ctx.fillStyle = 'rgba(251, 191, 36, 0.7)'
            ctx.fillRect(-10.2, -4.5, 1.6, 2.2)
            ctx.fillRect(-10.2, 2.3, 1.6, 2.2)
        } else {
            const coneGrad = ctx.createRadialGradient(8, 0, 1.5, 8, 0, 42)
            coneGrad.addColorStop(0, 'rgba(217, 249, 157, 0.14)')
            coneGrad.addColorStop(1, 'rgba(217, 249, 157, 0)')
            ctx.fillStyle = coneGrad
            ctx.beginPath()
            ctx.moveTo(8, 0)
            ctx.arc(8, 0, 42, -0.38, 0.38)
            ctx.closePath()
            ctx.fill()
        }

        ctx.strokeStyle = 'rgba(217, 249, 157, 0.74)'
        ctx.fillStyle = 'rgba(190, 242, 100, 0.16)'
        ctx.lineWidth = 1.3
        ctx.beginPath()
        ctx.roundRect(-9.5, -5.5, 19, 11, 3)
        ctx.fill()
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(3, 0)
        ctx.lineTo(8.5, 0)
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.88)'
        ctx.stroke()

        for (const wy of [-6.5, 6.5]) {
            ctx.save()
            ctx.translate(5.5, wy)
            ctx.rotate(car.steerAngle)
            ctx.fillStyle = 'rgba(217, 249, 157, 0.78)'
            ctx.fillRect(-2.6, -1.05, 5.2, 2.1)
            ctx.restore()
        }

        ctx.fillStyle = 'rgba(217, 249, 157, 0.58)'
        ctx.fillRect(-8, -7.5, 5.2, 2.1)
        ctx.fillRect(-8, 5.4, 5.2, 2.1)

        ctx.restore()
    }

    /** Mode 2: 2D LiDAR Rover */
    const stepRover = (dt: number): void => {
        const pos = { x: rover.x, y: rover.y }
        const goal = resolveTarget(pos)
        const goalMoved = Math.hypot(goal.x - rover.lastGoal.x, goal.y - rover.lastGoal.y)

        if (rover.path.length === 0 || goalMoved > 22 || elapsed - rover.lastPlanAt > 0.7) {
            rover.path = planVisibilityPath(pos, goal, obstacles, width, height, OBSTACLE_PAD)
            rover.lastPlanAt = elapsed
            rover.lastGoal = goal
        }

        const { point: lookahead } = getLookaheadPoint(pos, rover.path, 28, goal)
        const dx = lookahead.x - rover.x
        const dy = lookahead.y - rover.y
        const distToLook = Math.hypot(dx, dy) || 1
        const distToGoal = Math.hypot(goal.x - rover.x, goal.y - rover.y)

        const desiredSpeed = distToGoal > 12 ? clamp(distToGoal * 0.85, 28, 72) : 0
        let vxTarget = (dx / distToLook) * desiredSpeed
        let vyTarget = (dy / distToLook) * desiredSpeed

        const rep = computeSoftRepulsion(rover.x, rover.y, obstacles, 14)
        vxTarget += rep.x * 45
        vyTarget += rep.y * 45

        rover.vx += (vxTarget - rover.vx) * Math.min(1, dt * 4.8)
        rover.vy += (vyTarget - rover.vy) * Math.min(1, dt * 4.8)

        const speed = Math.hypot(rover.vx, rover.vy)
        if (speed > 76) {
            rover.vx = (rover.vx / speed) * 76
            rover.vy = (rover.vy / speed) * 76
        }

        rover.x += rover.vx * dt
        rover.y += rover.vy * dt
        const safe = pushOutsideRects(rover.x, rover.y, obstacles, HARD_PAD, width, height)
        rover.x = safe.x
        rover.y = safe.y

        if (speed > 3) {
            const targetH = Math.atan2(rover.vy, rover.vx)
            rover.heading = normalizeAngle(
                rover.heading + normalizeAngle(targetH - rover.heading) * Math.min(1, dt * 6),
            )
            const prev = rover.trail[rover.trail.length - 1]
            if (!prev || Math.hypot(rover.x - prev.x, rover.y - prev.y) > 4.5) {
                rover.trail.push({ x: rover.x, y: rover.y })
                if (rover.trail.length > 75) rover.trail.shift()
            }
        }

        rover.scanAngle = (rover.scanAngle + dt * 1.9) % (Math.PI * 2)

        for (let i = rover.hits.length - 1; i >= 0; i--) {
            rover.hits[i].life -= dt * 0.55
            if (rover.hits[i].life <= 0) rover.hits.splice(i, 1)
        }
    }

    const drawRover = (): void => {
        const rayCount = 34
        const maxRange = 260

        if (rover.trail.length > 1) {
            for (let i = 1; i < rover.trail.length; i++) {
                const alpha = (i / rover.trail.length) * 0.22
                ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                ctx.lineWidth = 1.1
                ctx.beginPath()
                ctx.moveTo(rover.trail[i - 1].x, rover.trail[i - 1].y)
                ctx.lineTo(rover.trail[i].x, rover.trail[i].y)
                ctx.stroke()
            }
        }

        for (let i = 0; i < rayCount; i++) {
            const angle = rover.scanAngle + (i / rayCount) * Math.PI * 2
            const dx = Math.cos(angle)
            const dy = Math.sin(angle)
            let closest = maxRange
            let hitSomething = false

            for (const r of obstacles) {
                const t = rayRectHit(rover.x, rover.y, dx, dy, r, closest)
                if (t !== null && t < closest) {
                    closest = t
                    hitSomething = true
                }
            }

            const endX = rover.x + dx * closest
            const endY = rover.y + dy * closest

            ctx.strokeStyle = hitSomething
                ? 'rgba(190, 242, 100, 0.18)'
                : 'rgba(190, 242, 100, 0.065)'
            ctx.lineWidth = 0.85
            ctx.beginPath()
            ctx.moveTo(rover.x, rover.y)
            ctx.lineTo(endX, endY)
            ctx.stroke()

            if (hitSomething && Math.random() < 0.38 && rover.hits.length < 190) {
                rover.hits.push({ x: endX, y: endY, life: 1 })
            }
        }

        for (const hit of rover.hits) {
            ctx.fillStyle = `rgba(217, 249, 157, ${(hit.life * 0.68).toFixed(3)})`
            ctx.beginPath()
            ctx.arc(hit.x, hit.y, 1.9, 0, Math.PI * 2)
            ctx.fill()
        }

        ctx.save()
        ctx.translate(rover.x, rover.y)
        ctx.rotate(rover.heading)
        ctx.fillStyle = 'rgba(190, 242, 100, 0.16)'
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.72)'
        ctx.lineWidth = 1.35
        ctx.beginPath()
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(7.5, 0)
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.88)'
        ctx.stroke()
        ctx.restore()
    }

    /** Mode 3: Faster Quadcopter Drone Swarm — individual visibility-graph paths + smooth damped arrival */
    const stepSwarm = (dt: number): void => {
        if (drones.length === 0) return

        let cx = 0
        let cy = 0
        for (const d of drones) {
            cx += d.x
            cy += d.y
        }
        const centroid = { x: cx / drones.length, y: cy / drones.length }
        const goal = resolveTarget(centroid)

        for (let i = 0; i < drones.length; i++) {
            const drone = drones[i]
            const dronePos = { x: drone.x, y: drone.y }

            // Each drone plans its own Visibility Graph path so stragglers always navigate around obstacles!
            const gMoved = Math.hypot(goal.x - drone.lastGoal.x, goal.y - drone.lastGoal.y)
            if (drone.path.length === 0 || gMoved > 22 || elapsed - drone.lastPlanAt > 0.55) {
                drone.path = planVisibilityPath(dronePos, goal, obstacles, width, height, OBSTACLE_PAD + 2)
                drone.lastPlanAt = elapsed
                drone.lastGoal = { x: goal.x, y: goal.y }
            }

            const { point: lookahead } = getLookaheadPoint(dronePos, drone.path, 42, goal)
            const distToGoal = Math.hypot(goal.x - drone.x, goal.y - drone.y)

            // Fly in a clean steady formation while cruising; only orbit gently once near the final goal
            const clearance = minDistToObstacles(lookahead.x, lookahead.y, obstacles, width, height)
            const effRadius =
                clearance < 24 ? 0 : clearance < 42 ? drone.orbitRadius * 0.35 : drone.orbitRadius
            const formationAngle =
                distToGoal < 65 ? drone.orbitOffset + elapsed * 0.55 : drone.orbitOffset
            const rawTarget = {
                x: lookahead.x + Math.cos(formationAngle) * effRadius,
                y: lookahead.y + Math.sin(formationAngle) * effRadius,
            }
            const safeTarget = pushOutsideRects(
                rawTarget.x,
                rawTarget.y,
                obstacles,
                OBSTACLE_PAD + 2,
                width,
                height,
            )

            const dx = safeTarget.x - drone.x
            const dy = safeTarget.y - drone.y
            const dist = Math.hypot(dx, dy) || 1
            const desiredSpd = clamp(dist * 1.65, 0, 126)
            let vxTarget = (dx / dist) * desiredSpd
            let vyTarget = (dy / dist) * desiredSpd

            const rep = computeSoftRepulsion(drone.x, drone.y, obstacles, 28)
            vxTarget += rep.x * 165
            vyTarget += rep.y * 165

            for (let j = 0; j < drones.length; j++) {
                if (i === j) continue
                const other = drones[j]
                const sx = drone.x - other.x
                const sy = drone.y - other.y
                const sd = Math.hypot(sx, sy) || 0.01
                if (sd < 36) {
                    const push = ((36 - sd) / 36) ** 2 * 115
                    vxTarget += (sx / sd) * push
                    vyTarget += (sy / sd) * push
                } else if (sd < 120) {
                    vxTarget += other.vx * 0.08
                    vyTarget += other.vy * 0.08
                }
            }

            const prevVx = drone.vx
            const prevVy = drone.vy
            drone.vx += (vxTarget - drone.vx) * Math.min(1, dt * 4.8)
            drone.vy += (vyTarget - drone.vy) * Math.min(1, dt * 4.8)

            const speed = Math.hypot(drone.vx, drone.vy)
            if (speed > 132) {
                drone.vx = (drone.vx / speed) * 132
                drone.vy = (drone.vy / speed) * 132
            }

            const instAx = (drone.vx - prevVx) / Math.max(dt, 0.008)
            const instAy = (drone.vy - prevVy) / Math.max(dt, 0.008)
            drone.ax += (instAx - drone.ax) * Math.min(1, dt * 8.5)
            drone.ay += (instAy - drone.ay) * Math.min(1, dt * 8.5)

            drone.x += drone.vx * dt
            drone.y += drone.vy * dt
            drone.rotorPhase += dt * 28

            if (speed > 3) {
                const targetH = Math.atan2(drone.vy, drone.vx)
                drone.heading = normalizeAngle(
                    drone.heading + normalizeAngle(targetH - drone.heading) * Math.min(1, dt * 7),
                )
            }
        }

        // Soft emergency overlap prevention only if drones genuinely touch (< 18px)
        const minSep = 18
        for (let i = 0; i < drones.length; i++) {
            for (let j = i + 1; j < drones.length; j++) {
                const a = drones[i]
                const b = drones[j]
                let sx = b.x - a.x
                let sy = b.y - a.y
                let sd = Math.hypot(sx, sy)
                if (sd < minSep) {
                    if (sd < 0.01) {
                        sx = 1
                        sy = 0
                        sd = 1
                    }
                    const overlap = (minSep - sd) * 0.35
                    const nx = sx / sd
                    const ny = sy / sd
                    a.x -= nx * overlap
                    a.y -= ny * overlap
                    b.x += nx * overlap
                    b.y += ny * overlap
                }
            }
        }

        for (const drone of drones) {
            const safe = pushOutsideRects(drone.x, drone.y, obstacles, HARD_PAD + 3, width, height)
            if (safe.x !== drone.x) drone.vx *= 0.3
            if (safe.y !== drone.y) drone.vy *= 0.3
            drone.x = safe.x
            drone.y = safe.y

            const prev = drone.trail[drone.trail.length - 1]
            if (!prev || Math.hypot(drone.x - prev.x, drone.y - prev.y) > 4.5) {
                drone.trail.push({ x: drone.x, y: drone.y })
                if (drone.trail.length > 44) drone.trail.shift()
            }
        }
    }

    const drawQuadcopter = (drone: DroneAgent): void => {
        const cosH = Math.cos(drone.heading)
        const sinH = Math.sin(drone.heading)
        const aFwd = drone.ax * cosH + drone.ay * sinH
        const aRight = -drone.ax * sinH + drone.ay * cosH

        // Emphasized pitch & roll tilt
        const pitch = clamp(aFwd / 155, -0.48, 0.48)
        const roll = clamp(aRight / 155, -0.48, 0.48)

        // Subtle altitude shadow offset that shifts with tilt
        ctx.save()
        ctx.translate(drone.x + 3.5 - drone.ax * 0.012, drone.y + 5.5 - drone.ay * 0.012)
        ctx.rotate(drone.heading)
        ctx.fillStyle = 'rgba(0, 0, 0, 0.22)'
        ctx.beginPath()
        ctx.ellipse(0, 0, 6.5, 5.5, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()

        ctx.save()
        ctx.translate(drone.x, drone.y)
        ctx.rotate(drone.heading)

        ctx.transform(
            1 - Math.abs(pitch) * 0.54,
            roll * 0.24,
            -pitch * 0.24,
            1 - Math.abs(roll) * 0.54,
            0,
            0,
        )

        const arm = 5.8
        const rotorR = 3.0
        const arms: readonly [number, number][] = [
            [arm, -arm],
            [arm, arm],
            [-arm, -arm],
            [-arm, arm],
        ]

        ctx.strokeStyle = 'rgba(217, 249, 157, 0.56)'
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.moveTo(-arm, -arm)
        ctx.lineTo(arm, arm)
        ctx.moveTo(arm, -arm)
        ctx.lineTo(-arm, arm)
        ctx.stroke()

        for (let i = 0; i < arms.length; i++) {
            const [rx, ry] = arms[i]
            const thrustBoost = clamp(
                (rx < 0 ? pitch : -pitch) * 0.9 + (ry < 0 ? roll : -roll) * 0.9,
                -0.2,
                0.55,
            )
            const fillAlpha = clamp(0.13 + thrustBoost * 0.55, 0.06, 0.48)
            const strokeAlpha = clamp(0.5 + thrustBoost * 0.72, 0.32, 0.96)

            ctx.fillStyle = `rgba(190, 242, 100, ${fillAlpha.toFixed(3)})`
            ctx.strokeStyle = `rgba(217, 249, 157, ${strokeAlpha.toFixed(3)})`
            ctx.lineWidth = 0.9
            ctx.beginPath()
            ctx.arc(rx, ry, rotorR * (1 + thrustBoost * 0.14), 0, Math.PI * 2)
            ctx.fill()
            ctx.stroke()

            const bladeAngle = drone.rotorPhase * (i % 2 === 0 ? 1 : -1) + i
            ctx.strokeStyle = `rgba(217, 249, 157, ${clamp(strokeAlpha + 0.1, 0.4, 0.95).toFixed(3)})`
            ctx.lineWidth = 0.8
            ctx.beginPath()
            ctx.moveTo(rx - Math.cos(bladeAngle) * 2.2, ry - Math.sin(bladeAngle) * 2.2)
            ctx.lineTo(rx + Math.cos(bladeAngle) * 2.2, ry + Math.sin(bladeAngle) * 2.2)
            ctx.stroke()
        }

        ctx.fillStyle = 'rgba(190, 242, 100, 0.36)'
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.84)'
        ctx.lineWidth = 1.05
        ctx.beginPath()
        ctx.roundRect(-2.7, -2.2, 5.4, 4.4, 1.3)
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = 'rgba(236, 252, 203, 0.98)'
        ctx.beginPath()
        ctx.arc(3.0, 0, 1.0, 0, Math.PI * 2)
        ctx.fill()

        ctx.restore()
    }

    const drawSwarm = (): void => {
        for (let i = 0; i < drones.length; i++) {
            for (let j = i + 1; j < drones.length; j++) {
                const a = drones[i]
                const b = drones[j]
                const d = Math.hypot(a.x - b.x, a.y - b.y)
                if (d < 160) {
                    const alpha = (1 - d / 160) * 0.18
                    ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                    ctx.lineWidth = 0.9
                    ctx.setLineDash([2, 4])
                    ctx.beginPath()
                    ctx.moveTo(a.x, a.y)
                    ctx.lineTo(b.x, b.y)
                    ctx.stroke()
                    ctx.setLineDash([])
                }
            }
        }

        for (const drone of drones) {
            if (drone.trail.length > 1) {
                for (let i = 1; i < drone.trail.length; i++) {
                    const alpha = (i / drone.trail.length) * 0.19
                    ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                    ctx.lineWidth = 1.05
                    ctx.beginPath()
                    ctx.moveTo(drone.trail[i - 1].x, drone.trail[i - 1].y)
                    ctx.lineTo(drone.trail[i].x, drone.trail[i].y)
                    ctx.stroke()
                }
            }
            drawQuadcopter(drone)
        }
    }

    const extractR2Path = (goal: Vec2): void => {
        if (r2.goalNodeIdx === -1) return
        const raw: Vec2[] = [goal]
        let cur = r2.goalNodeIdx
        let guard = 0
        while (cur !== -1 && guard < r2.nodes.length + 2) {
            raw.push({ x: r2.nodes[cur].x, y: r2.nodes[cur].y })
            cur = r2.nodes[cur].parent
            guard++
        }
        raw.reverse()
        r2.path = filletPath(raw, 12)
    }

    /** Mode 4: R2-D2 Astromech Droid running incremental RRT* (live path updates on every rewire!) */
    const growRRTStar = (goal: Vec2, iterations: number): void => {
        const maxNodes = 520
        const stepSize = 34
        const rewireRadius = 56
        const losPad = OBSTACLE_PAD - 2
        let treeImproved = false

        for (let iter = 0; iter < iterations && r2.nodes.length < maxNodes; iter++) {
            const sample: Vec2 =
                Math.random() < 0.25
                    ? goal
                    : { x: 14 + Math.random() * (width - 28), y: 14 + Math.random() * (height - 28) }

            let nearestIdx = 0
            let nearestDist = Number.POSITIVE_INFINITY
            for (let i = 0; i < r2.nodes.length; i++) {
                const n = r2.nodes[i]
                const d = Math.hypot(sample.x - n.x, sample.y - n.y)
                if (d < nearestDist) {
                    nearestDist = d
                    nearestIdx = i
                }
            }

            const nearest = r2.nodes[nearestIdx]
            const d = Math.min(stepSize, nearestDist)
            if (d < 4) continue
            const newPt: Vec2 = {
                x: nearest.x + ((sample.x - nearest.x) / nearestDist) * d,
                y: nearest.y + ((sample.y - nearest.y) / nearestDist) * d,
            }

            if (isInsideAny(newPt.x, newPt.y, obstacles, losPad)) continue
            if (!hasLineOfSight(nearest, newPt, obstacles, losPad)) continue

            let bestParent = nearestIdx
            let bestCost = nearest.cost + d
            const neighbors: number[] = []

            for (let i = 0; i < r2.nodes.length; i++) {
                const n = r2.nodes[i]
                const nd = Math.hypot(newPt.x - n.x, newPt.y - n.y)
                if (nd <= rewireRadius) {
                    neighbors.push(i)
                    if (n.cost + nd < bestCost && hasLineOfSight(n, newPt, obstacles, losPad)) {
                        bestParent = i
                        bestCost = n.cost + nd
                    }
                }
            }

            const newIdx = r2.nodes.length
            r2.nodes.push({ x: newPt.x, y: newPt.y, parent: bestParent, cost: bestCost })

            for (const nIdx of neighbors) {
                if (nIdx === bestParent) continue
                const nb = r2.nodes[nIdx]
                const nd = Math.hypot(nb.x - newPt.x, nb.y - newPt.y)
                if (bestCost + nd < nb.cost && hasLineOfSight(newPt, nb, obstacles, losPad)) {
                    nb.parent = newIdx
                    nb.cost = bestCost + nd
                    treeImproved = true
                }
            }

            const distToGoal = Math.hypot(newPt.x - goal.x, newPt.y - goal.y)
            if (distToGoal < 38 && hasLineOfSight(newPt, goal, obstacles, losPad)) {
                const existingCost =
                    r2.goalNodeIdx === -1
                        ? Number.POSITIVE_INFINITY
                        : r2.nodes[r2.goalNodeIdx].cost +
                          Math.hypot(r2.nodes[r2.goalNodeIdx].x - goal.x, r2.nodes[r2.goalNodeIdx].y - goal.y)
                if (bestCost + distToGoal < existingCost) {
                    r2.goalNodeIdx = newIdx
                    treeImproved = true
                }
            }
        }

        // Re-extract R2's active path whenever RRT* rewires or finds a better goal connection!
        if (treeImproved && r2.goalNodeIdx !== -1) {
            extractR2Path(goal)
        }
    }

    const stepR2D2 = (dt: number): void => {
        const pos = { x: r2.x, y: r2.y }
        const goal = resolveTarget(pos)
        const goalMoved = Math.hypot(goal.x - r2.treeGoal.x, goal.y - r2.treeGoal.y)

        if (r2.nodes.length === 0 || goalMoved > 28) {
            resetRRTTree(goal)
        }

        // Grow RRT* densely each frame (faster while searching, steady rewiring once connected)
        growRRTStar(goal, r2.goalNodeIdx === -1 ? 26 : 10)

        // Follow optimal RRT* path once connected; if a far target hasn't connected yet, bridge via Visibility Graph so R2 never stalls
        let trackPath = r2.path
        if (trackPath.length < 2 && r2.nodes.length >= 90) {
            trackPath = planVisibilityPath(pos, goal, obstacles, width, height, OBSTACLE_PAD)
        } else if (trackPath.length < 2 && r2.nodes.length > 4) {
            let bestI = 0
            let bestD = Number.POSITIVE_INFINITY
            for (let i = 0; i < r2.nodes.length; i++) {
                const d = Math.hypot(r2.nodes[i].x - goal.x, r2.nodes[i].y - goal.y)
                if (d < bestD) {
                    bestD = d
                    bestI = i
                }
            }
            const partial: Vec2[] = []
            let cur = bestI
            while (cur !== -1) {
                partial.push({ x: r2.nodes[cur].x, y: r2.nodes[cur].y })
                cur = r2.nodes[cur].parent
            }
            partial.reverse()
            if (partial.length >= 2) trackPath = partial
        }

        const { point: lookahead } = getLookaheadPoint(pos, trackPath, 28, goal)
        const dx = lookahead.x - r2.x
        const dy = lookahead.y - r2.y
        const distToLook = Math.hypot(dx, dy) || 1
        const distToGoal = Math.hypot(goal.x - r2.x, goal.y - r2.y)

        const desiredSpeed =
            trackPath.length >= 2 && distToGoal > 12 ? clamp(distToGoal * 0.8, 24, 66) : 0
        let vxTarget = (dx / distToLook) * desiredSpeed
        let vyTarget = (dy / distToLook) * desiredSpeed

        const rep = computeSoftRepulsion(r2.x, r2.y, obstacles, 18)
        vxTarget += rep.x * 55
        vyTarget += rep.y * 55

        r2.vx += (vxTarget - r2.vx) * Math.min(1, dt * 4.5)
        r2.vy += (vyTarget - r2.vy) * Math.min(1, dt * 4.5)

        const speed = Math.hypot(r2.vx, r2.vy)
        if (speed > 72) {
            r2.vx = (r2.vx / speed) * 72
            r2.vy = (r2.vy / speed) * 72
        }

        r2.x += r2.vx * dt
        r2.y += r2.vy * dt
        const safe = pushOutsideRects(r2.x, r2.y, obstacles, HARD_PAD + 2, width, height)
        r2.x = safe.x
        r2.y = safe.y

        if (speed > 3) {
            const targetH = Math.atan2(r2.vy, r2.vx)
            r2.heading = normalizeAngle(
                r2.heading + normalizeAngle(targetH - r2.heading) * Math.min(1, dt * 5.5),
            )
            const prev = r2.trail[r2.trail.length - 1]
            if (!prev || Math.hypot(r2.x - prev.x, r2.y - prev.y) > 4.5) {
                r2.trail.push({ x: r2.x, y: r2.y })
                if (r2.trail.length > 65) r2.trail.shift()
            }
        }

        // Independent playful R2-D2 dome swivel (peeks toward goal + gentle curious scan)
        const goalAngle = Math.atan2(goal.y - r2.y, goal.x - r2.x)
        const scanOffset = Math.sin(elapsed * 2.1) * 0.35
        const desiredDome = normalizeAngle(goalAngle + scanOffset)
        r2.domeAngle = normalizeAngle(
            r2.domeAngle + normalizeAngle(desiredDome - r2.domeAngle) * Math.min(1, dt * 4.5),
        )
    }

    const drawR2D2 = (): void => {
        // Draw subtle RRT* exploration tree in hologram astromech blue
        ctx.strokeStyle = 'rgba(125, 196, 255, 0.085)'
        ctx.lineWidth = 0.75
        ctx.beginPath()
        for (let i = 1; i < r2.nodes.length; i++) {
            const n = r2.nodes[i]
            const p = r2.nodes[n.parent]
            if (!p) continue
            ctx.moveTo(p.x, p.y)
            ctx.lineTo(n.x, n.y)
        }
        ctx.stroke()

        // Tiny RRT* tree vertices
        ctx.fillStyle = 'rgba(125, 196, 255, 0.15)'
        for (let i = 1; i < r2.nodes.length; i++) {
            ctx.fillRect(r2.nodes[i].x - 0.7, r2.nodes[i].y - 0.7, 1.4, 1.4)
        }

        // Highlight optimal rewired RRT* path once connected
        if (r2.path.length > 1) {
            ctx.save()
            ctx.beginPath()
            ctx.moveTo(r2.x, r2.y)
            for (const p of r2.path) ctx.lineTo(p.x, p.y)
            ctx.strokeStyle = 'rgba(165, 243, 252, 0.3)'
            ctx.lineWidth = 1.35
            ctx.setLineDash([4, 5])
            ctx.stroke()
            ctx.setLineDash([])
            ctx.restore()
        }

        // Faint rolling trail
        if (r2.trail.length > 1) {
            for (let i = 1; i < r2.trail.length; i++) {
                const alpha = (i / r2.trail.length) * 0.2
                ctx.strokeStyle = `rgba(125, 196, 255, ${alpha.toFixed(3)})`
                ctx.lineWidth = 1.1
                ctx.beginPath()
                ctx.moveTo(r2.trail[i - 1].x, r2.trail[i - 1].y)
                ctx.lineTo(r2.trail[i].x, r2.trail[i].y)
                ctx.stroke()
            }
        }

        // Top-down R2-D2 tripod chassis (two main side legs + iconic smaller center front foot)
        ctx.save()
        ctx.translate(r2.x, r2.y)
        ctx.rotate(r2.heading)

        // Left & right main leg shoulders
        ctx.fillStyle = 'rgba(226, 232, 240, 0.5)'
        ctx.strokeStyle = 'rgba(125, 196, 255, 0.7)'
        ctx.lineWidth = 0.95
        ctx.beginPath()
        ctx.roundRect(-4.2, -10.5, 8.4, 2.7, 1)
        ctx.roundRect(-4.2, 7.8, 8.4, 2.7, 1)
        ctx.fill()
        ctx.stroke()

        // Iconic center front third tripod leg (clearly visible ahead of the dome)
        ctx.fillStyle = 'rgba(226, 232, 240, 0.74)'
        ctx.strokeStyle = 'rgba(125, 196, 255, 0.92)'
        ctx.lineWidth = 1.05
        ctx.beginPath()
        ctx.roundRect(6.8, -2.2, 5.4, 4.4, 1.2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()

        // Independently swiveling R2-D2 dome!
        ctx.save()
        ctx.translate(r2.x, r2.y)
        ctx.rotate(r2.domeAngle)

        // Silver-white dome shell
        ctx.fillStyle = 'rgba(226, 232, 240, 0.24)'
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)'
        ctx.lineWidth = 1.3
        ctx.beginPath()
        ctx.arc(0, 0, 8.2, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()

        // Classic blue dome wedge panels around perimeter
        ctx.strokeStyle = 'rgba(96, 165, 250, 0.82)'
        ctx.lineWidth = 2.1
        const panels: readonly [number, number][] = [
            [-0.45, 0.45],
            [0.95, 1.55],
            [2.05, 2.65],
            [-2.65, -2.05],
            [-1.55, -0.95],
        ]
        for (const [a1, a2] of panels) {
            ctx.beginPath()
            ctx.arc(0, 0, 5.8, a1, a2)
            ctx.stroke()
        }

        // Inner top ring
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.4)'
        ctx.lineWidth = 0.8
        ctx.beginPath()
        ctx.arc(0, 0, 2.8, 0, Math.PI * 2)
        ctx.stroke()

        // Front radar eye lens
        ctx.fillStyle = 'rgba(56, 189, 248, 0.95)'
        ctx.beginPath()
        ctx.arc(6.0, 0, 1.7, 0, Math.PI * 2)
        ctx.fill()

        // Tiny red logic/holo LED
        ctx.fillStyle = 'rgba(248, 113, 113, 0.85)'
        ctx.beginPath()
        ctx.arc(4.8, 3.1, 1.0, 0, Math.PI * 2)
        ctx.fill()

        ctx.restore()
    }

    const frame = (now: number): void => {
        rafId = null
        if (document.hidden || !shouldAnimate()) return

        const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016
        lastTime = now
        elapsed += dt

        ctx.clearRect(0, 0, width, height)

        if (archetype === 'mpc') {
            stepMpcCar(dt)
            drawTargetMarker()
            drawMpcCar()
        } else if (archetype === 'lidar') {
            stepRover(dt)
            drawTargetMarker()
            drawRover()
        } else if (archetype === 'r2d2') {
            stepR2D2(dt)
            drawTargetMarker()
            drawR2D2()
        } else {
            stepSwarm(dt)
            drawTargetMarker()
            drawSwarm()
        }

        rafId = window.requestAnimationFrame(frame)
    }

    const start = (): void => {
        updateControlUI()
        if (!shouldAnimate() || document.hidden || rafId !== null) return
        lastTime = 0
        rafId = window.requestAnimationFrame(frame)
    }

    const stop = (): void => {
        if (rafId !== null) {
            window.cancelAnimationFrame(rafId)
            rafId = null
        }
        updateControlUI()
    }

    cycleBtn?.addEventListener('click', () => {
        const nextIdx = (ARCHETYPES.indexOf(archetype) + 1) % ARCHETYPES.length
        archetype = ARCHETYPES[nextIdx]
        userPaused = false
        sessionStorage.removeItem('robot-paused')
        resizeCanvas()
        initAgents()
        start()
    })

    toggleBtn?.addEventListener('click', () => {
        if (shouldAnimate()) {
            userPaused = true
            sessionStorage.setItem('robot-paused', '1')
            stop()
            ctx.clearRect(0, 0, width, height)
        } else {
            userPaused = false
            sessionStorage.removeItem('robot-paused')
            resizeCanvas()
            if (obstacles.length === 0) initAgents()
            start()
        }
    })

    let resizeTimer: number | undefined
    const handleResize = (): void => {
        window.clearTimeout(resizeTimer)
        resizeTimer = window.setTimeout(() => {
            if (!shouldAnimate()) {
                stop()
                ctx.clearRect(0, 0, width, height)
                return
            }
            resizeCanvas()
            start()
        }, 120)
    }

    let scrollQueued = false
    const queueObstacleRefresh = (): void => {
        if (scrollQueued) return
        scrollQueued = true
        window.requestAnimationFrame(() => {
            scrollQueued = false
            refreshObstacles()
        })
    }

    const isOverBackground = (clientX: number, clientY: number, target: EventTarget | null): boolean => {
        if (target instanceof Element) {
            if (target.closest('[data-obstacle], #robot-control, a, button')) return false
        }
        return !isInsideAny(clientX, clientY, obstacles, 2)
    }

    window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return
        pointer.x = e.clientX
        pointer.y = e.clientY
        pointer.onBackground = isOverBackground(e.clientX, e.clientY, e.target)
        if (pointer.onBackground) {
            pointer.lastMove = elapsed
        }
    })

    window.addEventListener('click', (e) => {
        if (!shouldAnimate()) return
        if (!isOverBackground(e.clientX, e.clientY, e.target)) return
        pinnedTarget = { x: e.clientX, y: e.clientY, setAt: elapsed }
        pinnedArrivedAt = null
    })

    document.documentElement.addEventListener('mouseleave', () => {
        pointer.onBackground = false
    })

    window.addEventListener('resize', handleResize, { passive: true })
    window.addEventListener('scroll', queueObstacleRefresh, { passive: true })
    scrollClipEl?.addEventListener('scroll', queueObstacleRefresh, { passive: true })
    window.addEventListener('obstacles-changed', refreshObstacles)

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) stop()
        else start()
    })

    if (!canDisplay()) {
        updateControlUI()
        return
    }

    resizeCanvas()
    initAgents()
    window.setTimeout(refreshObstacles, 450)
    start()
}
