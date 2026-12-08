type Archetype = 'lidar' | 'planner' | 'swarm'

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
    heading: number
    rotorPhase: number
    orbitOffset: number
    orbitRadius: number
    trail: Vec2[]
}

const ARCHETYPES: readonly Archetype[] = ['lidar', 'planner', 'swarm']
const MIN_VIEWPORT_WIDTH = 768
const OBSTACLE_PADDING = 5
const GRID_CELL = 20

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

function isBlocked(x: number, y: number, obstacles: Rect[], pad = OBSTACLE_PADDING): boolean {
    for (const r of obstacles) {
        if (pointInRect(x, y, r, pad)) return true
    }
    return false
}

function pushOutsideRects(
    x: number,
    y: number,
    obstacles: Rect[],
    pad: number,
    w: number,
    h: number,
): Vec2 {
    let px = clamp(x, 16, w - 16)
    let py = clamp(y, 16, h - 16)

    for (let iter = 0; iter < 4; iter++) {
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
                if (m === dLeft) px = left - 1.5
                else if (m === dRight) px = right + 1.5
                else if (m === dTop) py = top - 1.5
                else py = bottom + 1.5
                moved = true
            }
        }
        px = clamp(px, 16, w - 16)
        py = clamp(py, 16, h - 16)
        if (!moved) break
    }

    return { x: px, y: py }
}

function buildPatrolRoute(obstacles: Rect[], w: number, h: number): Vec2[] {
    const gutterX = obstacles.length > 0 ? Math.min(obstacles[0].right + 20, w * 0.42) : w * 0.35
    const leftX = Math.max(22, obstacles.length > 0 ? obstacles[0].left * 0.5 : 32)
    const rightX = Math.min(w - 22, w - leftX)

    const raw: Vec2[] = [
        { x: gutterX, y: h * 0.2 },
        { x: gutterX, y: h * 0.52 },
        { x: gutterX, y: h * 0.82 },
        { x: leftX, y: h * 0.82 },
        { x: leftX, y: h * 0.22 },
        { x: w * 0.55, y: 20 },
        { x: rightX, y: h * 0.22 },
        { x: rightX, y: h * 0.55 },
        { x: rightX, y: h * 0.84 },
        { x: w * 0.55, y: h - 22 },
    ]

    const route = raw
        .map((p) => pushOutsideRects(p.x, p.y, obstacles, OBSTACLE_PADDING + 4, w, h))
        .filter((p) => !isBlocked(p.x, p.y, obstacles, OBSTACLE_PADDING))

    return route.length > 0 ? route : [{ x: 30, y: 30 }, { x: w - 30, y: h - 30 }]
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

function computeRepulsion(x: number, y: number, obstacles: Rect[], influence: number): Vec2 {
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
            const nx = dx / dist
            const ny = dy / dist
            fx += (nx * 1.1 - ny * 0.25) * strength
            fy += (ny * 1.1 + nx * 0.25) * strength
        }
    }

    return { x: fx, y: fy }
}

function planGridPath(
    start: Vec2,
    goal: Vec2,
    obstacles: Rect[],
    w: number,
    h: number,
): Vec2[] {
    const cols = Math.max(2, Math.ceil(w / GRID_CELL))
    const rows = Math.max(2, Math.ceil(h / GRID_CELL))
    const total = cols * rows

    const blocked = new Uint8Array(total)
    for (let gy = 0; gy < rows; gy++) {
        const py = gy * GRID_CELL + GRID_CELL * 0.5
        for (let gx = 0; gx < cols; gx++) {
            const px = gx * GRID_CELL + GRID_CELL * 0.5
            if (isBlocked(px, py, obstacles, OBSTACLE_PADDING - 1)) {
                blocked[gy * cols + gx] = 1
            }
        }
    }

    const toCell = (p: Vec2): number => {
        const gx = clamp(Math.floor(p.x / GRID_CELL), 0, cols - 1)
        const gy = clamp(Math.floor(p.y / GRID_CELL), 0, rows - 1)
        return gy * cols + gx
    }

    const findNearestFree = (idx: number): number => {
        if (!blocked[idx]) return idx
        const sx = idx % cols
        const sy = Math.floor(idx / cols)
        for (let rad = 1; rad <= 8; rad++) {
            for (let dy = -rad; dy <= rad; dy++) {
                for (let dx = -rad; dx <= rad; dx++) {
                    const nx = sx + dx
                    const ny = sy + dy
                    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
                    const nIdx = ny * cols + nx
                    if (!blocked[nIdx]) return nIdx
                }
            }
        }
        return idx
    }

    const startIdx = findNearestFree(toCell(start))
    const goalIdx = findNearestFree(toCell(goal))
    if (startIdx === goalIdx) return [goal]

    const gScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY)
    const fScore = new Float32Array(total).fill(Number.POSITIVE_INFINITY)
    const cameFrom = new Int32Array(total).fill(-1)
    const closed = new Uint8Array(total)
    const inOpen = new Uint8Array(total)
    const open: number[] = [startIdx]

    const gxGoal = goalIdx % cols
    const gyGoal = Math.floor(goalIdx / cols)

    const heuristic = (idx: number): number => {
        const x = idx % cols
        const y = Math.floor(idx / cols)
        return Math.hypot(x - gxGoal, y - gyGoal)
    }

    gScore[startIdx] = 0
    fScore[startIdx] = heuristic(startIdx)
    inOpen[startIdx] = 1

    const dirs: readonly [number, number, number][] = [
        [1, 0, 1],
        [-1, 0, 1],
        [0, 1, 1],
        [0, -1, 1],
        [1, 1, Math.SQRT2],
        [-1, 1, Math.SQRT2],
        [1, -1, Math.SQRT2],
        [-1, -1, Math.SQRT2],
    ]

    let iterations = 0
    const maxIterations = 1500
    let bestIdx = startIdx
    let bestH = heuristic(startIdx)

    while (open.length > 0 && iterations < maxIterations) {
        iterations++
        let lowestPos = 0
        for (let i = 1; i < open.length; i++) {
            if (fScore[open[i]] < fScore[open[lowestPos]]) {
                lowestPos = i
            }
        }

        const current = open[lowestPos]
        open[lowestPos] = open[open.length - 1]
        open.pop()
        inOpen[current] = 0

        if (current === goalIdx) {
            bestIdx = current
            break
        }

        closed[current] = 1
        const cx = current % cols
        const cy = Math.floor(current / cols)

        for (const [dx, dy, cost] of dirs) {
            const nx = cx + dx
            const ny = cy + dy
            if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue
            const nIdx = ny * cols + nx
            if (closed[nIdx] || blocked[nIdx]) continue

            const tentativeG = gScore[current] + cost
            if (tentativeG < gScore[nIdx]) {
                cameFrom[nIdx] = current
                gScore[nIdx] = tentativeG
                const hVal = heuristic(nIdx)
                fScore[nIdx] = tentativeG + hVal
                if (hVal < bestH) {
                    bestH = hVal
                    bestIdx = nIdx
                }
                if (!inOpen[nIdx]) {
                    open.push(nIdx)
                    inOpen[nIdx] = 1
                }
            }
        }
    }

    const raw: Vec2[] = []
    let cur = bestIdx
    while (cur !== -1) {
        raw.push({
            x: (cur % cols) * GRID_CELL + GRID_CELL * 0.5,
            y: Math.floor(cur / cols) * GRID_CELL + GRID_CELL * 0.5,
        })
        if (cur === startIdx) break
        cur = cameFrom[cur]
    }
    raw.reverse()

    if (raw.length <= 2) return raw

    // Two light Chaikin passes for smooth, curvature-friendly trajectories
    let pts = raw
    for (let pass = 0; pass < 2; pass++) {
        const next: Vec2[] = [pts[0]]
        for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i]
            const b = pts[i + 1]
            next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 })
            next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 })
        }
        next.push(pts[pts.length - 1])
        pts = next
    }
    return pts
}

function getLookaheadPoint(pos: Vec2, path: Vec2[], lookDist: number, fallback: Vec2): Vec2 {
    if (path.length === 0) return fallback
    // Find closest index along path first so robot always looks forward
    let closestIdx = 0
    let closestDist = Number.POSITIVE_INFINITY
    for (let i = 0; i < path.length; i++) {
        const d = Math.hypot(path[i].x - pos.x, path[i].y - pos.y)
        if (d < closestDist) {
            closestDist = d
            closestIdx = i
        }
    }
    for (let i = closestIdx; i < path.length; i++) {
        if (Math.hypot(path[i].x - pos.x, path[i].y - pos.y) >= lookDist) {
            return path[i]
        }
    }
    return path[path.length - 1]
}

function getInitialArchetype(): Archetype {
    const param = new URLSearchParams(window.location.search).get('robot')
    if (param === 'planner' || param === 'lidar' || param === 'swarm') {
        return param
    }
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
        inWindow: false,
        lastMove: -999,
    }

    // Mode 1: Smooth Pure-Pursuit Ackermann Car
    const plannerBot = {
        x: 40,
        y: 120,
        heading: Math.PI * 0.5,
        steerAngle: 0,
        speed: 0,
        path: [] as Vec2[],
        trailLeft: [] as Vec2[],
        trailRight: [] as Vec2[],
        lastPlanAt: -10,
        lastGoal: { x: 0, y: 0 },
    }

    // Mode 2: A*-Guided 2D LiDAR Patrol Rover
    const lidarBot = {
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

    // Mode 3: Path-Guided Quadcopter Drone Swarm (3–7 drones)
    let drones: DroneAgent[] = []
    const swarmNav = {
        path: [] as Vec2[],
        lastPlanAt: -10,
        lastGoal: { x: 0, y: 0 },
    }

    const updateControlUI = (): void => {
        canvas.dataset.archetype = archetype
        const running = shouldAnimate()
        if (labelEl) {
            labelEl.textContent =
                archetype === 'swarm' ? `drones (${drones.length})` : archetype
        }
        if (toggleBtn) {
            toggleBtn.textContent = running ? 'pause' : 'play'
        }
        if (dotEl) {
            dotEl.classList.toggle('bg-lime-200', running)
            dotEl.classList.toggle('bg-stone-500', !running)
            dotEl.classList.toggle('shadow-[0_0_8px_rgba(190,255,175,0.8)]', running)
        }
    }

    const refreshObstacles = (): void => {
        const nodes = document.querySelectorAll<HTMLElement>('[data-obstacle]')
        const next: Rect[] = []
        for (const el of nodes) {
            if (el.offsetParent === null) continue
            const r = el.getBoundingClientRect()
            if (r.width < 4 || r.height < 4) continue
            if (r.bottom < -40 || r.top > height + 40) continue
            next.push({
                left: r.left,
                top: r.top,
                right: r.right,
                bottom: r.bottom,
            })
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

    const initAgents = (): void => {
        const startPt = patrolRoute[0] ?? { x: 36, y: height * 0.35 }
        patrolIdx = 1 % Math.max(1, patrolRoute.length)
        patrolSwitchAt = elapsed

        plannerBot.x = startPt.x
        plannerBot.y = startPt.y
        plannerBot.speed = 0
        plannerBot.steerAngle = 0
        plannerBot.trailLeft = []
        plannerBot.trailRight = []
        plannerBot.path = []
        plannerBot.lastPlanAt = -10

        lidarBot.x = startPt.x
        lidarBot.y = startPt.y
        lidarBot.vx = 0
        lidarBot.vy = 0
        lidarBot.path = []
        lidarBot.lastPlanAt = -10
        lidarBot.trail = []
        lidarBot.hits = []

        const count = 3 + Math.floor(Math.random() * 5) // 3 to 7 drones
        drones = Array.from({ length: count }, (_, i) => {
            const base = patrolRoute[i % patrolRoute.length] ?? startPt
            const safe = pushOutsideRects(
                base.x + (i - count * 0.5) * 9,
                base.y + (i - count * 0.5) * 11,
                obstacles,
                OBSTACLE_PADDING,
                width,
                height,
            )
            return {
                x: safe.x,
                y: safe.y,
                vx: Math.cos(i * 1.4) * 26,
                vy: Math.sin(i * 1.4) * 26,
                heading: i * 1.4,
                rotorPhase: Math.random() * Math.PI * 2,
                orbitOffset: (i * Math.PI * 2) / count,
                orbitRadius: 24 + (i % 3) * 10,
                trail: [],
            }
        })
        swarmNav.path = []
        swarmNav.lastPlanAt = -10
        updateControlUI()
    }

    const getTargetFor = (agentPos: Vec2): Vec2 => {
        // Track cursor whenever it's inside the viewport & moved within 18s
        const cursorActive = pointer.inWindow && elapsed - pointer.lastMove < 18
        if (cursorActive) {
            return pushOutsideRects(pointer.x, pointer.y, obstacles, OBSTACLE_PADDING + 6, width, height)
        }

        // Structured layout patrol when idle
        const wp = patrolRoute[patrolIdx] ?? { x: width * 0.5, y: 24 }
        const dist = Math.hypot(wp.x - agentPos.x, wp.y - agentPos.y)
        if (dist < 42 || elapsed - patrolSwitchAt > 9) {
            patrolIdx = (patrolIdx + 1) % Math.max(1, patrolRoute.length)
            patrolSwitchAt = elapsed
        }
        return patrolRoute[patrolIdx] ?? wp
    }

    const stepPlanner = (dt: number): void => {
        const pos = { x: plannerBot.x, y: plannerBot.y }
        const goal = getTargetFor(pos)
        const goalMoved = Math.hypot(goal.x - plannerBot.lastGoal.x, goal.y - plannerBot.lastGoal.y)

        if (
            plannerBot.path.length === 0 ||
            goalMoved > 34 ||
            elapsed - plannerBot.lastPlanAt > 0.85
        ) {
            plannerBot.path = planGridPath(pos, goal, obstacles, width, height)
            plannerBot.lastPlanAt = elapsed
            plannerBot.lastGoal = goal
        }

        // True geometric Pure Pursuit with speed-adaptive lookahead (eliminates L-R oscillation)
        const lookDist = clamp(plannerBot.speed * 0.65 + 36, 44, 78)
        const lookahead = getLookaheadPoint(pos, plannerBot.path, lookDist, goal)
        const distToGoal = Math.hypot(goal.x - plannerBot.x, goal.y - plannerBot.y)

        const rep = computeRepulsion(plannerBot.x, plannerBot.y, obstacles, 20)
        const dx = lookahead.x - plannerBot.x + rep.x * 22
        const dy = lookahead.y - plannerBot.y + rep.y * 22
        const ld = Math.max(24, Math.hypot(dx, dy))
        const alpha = normalizeAngle(Math.atan2(dy, dx) - plannerBot.heading)

        const wheelbase = 18
        const maxSteer = 0.62
        // Pure pursuit curvature formula: delta = atan(2 * L * sin(alpha) / Ld)
        const rawSteer = Math.atan2(2 * wheelbase * Math.sin(alpha), ld)
        // If target is sharply behind, smoothly turn at max lock
        const desiredSteer =
            Math.abs(alpha) > Math.PI * 0.65
                ? Math.sign(alpha) * maxSteer
                : clamp(rawSteer, -maxSteer, maxSteer)

        // Critically damped steering rate limit
        const maxSteerRate = 2.8 * dt
        const steerDelta = clamp(desiredSteer - plannerBot.steerAngle, -maxSteerRate, maxSteerRate)
        plannerBot.steerAngle += steerDelta

        // Slow gently into tight turns and when approaching the goal
        const turnFactor = 1 / (1 + Math.abs(plannerBot.steerAngle) * 1.35)
        const targetSpeed =
            distToGoal > 18 ? clamp(distToGoal * 0.95, 34, 108) * turnFactor : 0
        plannerBot.speed += (targetSpeed - plannerBot.speed) * Math.min(1, dt * 3.8)

        const angularVel = (plannerBot.speed / wheelbase) * Math.tan(plannerBot.steerAngle)
        plannerBot.heading = normalizeAngle(plannerBot.heading + angularVel * dt)
        plannerBot.x += Math.cos(plannerBot.heading) * plannerBot.speed * dt
        plannerBot.y += Math.sin(plannerBot.heading) * plannerBot.speed * dt

        const safe = pushOutsideRects(plannerBot.x, plannerBot.y, obstacles, OBSTACLE_PADDING, width, height)
        plannerBot.x = safe.x
        plannerBot.y = safe.y

        if (plannerBot.speed > 5) {
            const halfTrack = 6
            const nx = -Math.sin(plannerBot.heading) * halfTrack
            const ny = Math.cos(plannerBot.heading) * halfTrack
            const prev = plannerBot.trailLeft[plannerBot.trailLeft.length - 1]
            if (!prev || Math.hypot(plannerBot.x + nx - prev.x, plannerBot.y + ny - prev.y) > 5) {
                plannerBot.trailLeft.push({ x: plannerBot.x + nx, y: plannerBot.y + ny })
                plannerBot.trailRight.push({ x: plannerBot.x - nx, y: plannerBot.y - ny })
                if (plannerBot.trailLeft.length > 105) {
                    plannerBot.trailLeft.shift()
                    plannerBot.trailRight.shift()
                }
            }
        }
    }

    const drawPlanner = (): void => {
        if (plannerBot.path.length > 1) {
            ctx.save()
            ctx.beginPath()
            ctx.moveTo(plannerBot.x, plannerBot.y)
            for (const p of plannerBot.path) {
                ctx.lineTo(p.x, p.y)
            }
            ctx.strokeStyle = 'rgba(190, 242, 100, 0.28)'
            ctx.lineWidth = 1.3
            ctx.setLineDash([4, 6])
            ctx.stroke()
            ctx.setLineDash([])

            const end = plannerBot.path[plannerBot.path.length - 1]
            ctx.strokeStyle = 'rgba(217, 249, 157, 0.45)'
            ctx.lineWidth = 1.2
            ctx.beginPath()
            ctx.moveTo(end.x - 5, end.y)
            ctx.lineTo(end.x + 5, end.y)
            ctx.moveTo(end.x, end.y - 5)
            ctx.lineTo(end.x, end.y + 5)
            ctx.stroke()
            ctx.restore()
        }

        for (const trail of [plannerBot.trailLeft, plannerBot.trailRight]) {
            if (trail.length < 2) continue
            for (let i = 1; i < trail.length; i++) {
                const alpha = (i / trail.length) * 0.22
                ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                ctx.lineWidth = 1.1
                ctx.beginPath()
                ctx.moveTo(trail[i - 1].x, trail[i - 1].y)
                ctx.lineTo(trail[i].x, trail[i].y)
                ctx.stroke()
            }
        }

        ctx.save()
        ctx.translate(plannerBot.x, plannerBot.y)
        ctx.rotate(plannerBot.heading)

        const coneGrad = ctx.createRadialGradient(10, 0, 2, 10, 0, 52)
        coneGrad.addColorStop(0, 'rgba(217, 249, 157, 0.14)')
        coneGrad.addColorStop(1, 'rgba(217, 249, 157, 0)')
        ctx.fillStyle = coneGrad
        ctx.beginPath()
        ctx.moveTo(10, 0)
        ctx.arc(10, 0, 52, -0.4, 0.4)
        ctx.closePath()
        ctx.fill()

        ctx.strokeStyle = 'rgba(217, 249, 157, 0.72)'
        ctx.fillStyle = 'rgba(190, 242, 100, 0.16)'
        ctx.lineWidth = 1.45
        ctx.beginPath()
        ctx.roundRect(-12, -7, 24, 14, 4)
        ctx.fill()
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(4, 0)
        ctx.lineTo(11, 0)
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.85)'
        ctx.stroke()

        for (const wy of [-8.2, 8.2]) {
            ctx.save()
            ctx.translate(7, wy)
            ctx.rotate(plannerBot.steerAngle)
            ctx.fillStyle = 'rgba(217, 249, 157, 0.74)'
            ctx.fillRect(-3.2, -1.3, 6.4, 2.6)
            ctx.restore()
        }

        ctx.fillStyle = 'rgba(217, 249, 157, 0.6)'
        ctx.fillRect(-10, -9.5, 6.4, 2.6)
        ctx.fillRect(-10, 6.9, 6.4, 2.6)

        ctx.restore()
    }

    const stepLidar = (dt: number): void => {
        const pos = { x: lidarBot.x, y: lidarBot.y }
        const goal = getTargetFor(pos)
        const goalMoved = Math.hypot(goal.x - lidarBot.lastGoal.x, goal.y - lidarBot.lastGoal.y)

        // Use A* nominal trajectory so the LiDAR rover never gets trapped behind cards
        if (
            lidarBot.path.length === 0 ||
            goalMoved > 34 ||
            elapsed - lidarBot.lastPlanAt > 0.75
        ) {
            lidarBot.path = planGridPath(pos, goal, obstacles, width, height)
            lidarBot.lastPlanAt = elapsed
            lidarBot.lastGoal = goal
        }

        const lookahead = getLookaheadPoint(pos, lidarBot.path, 42, goal)
        const dx = lookahead.x - lidarBot.x
        const dy = lookahead.y - lidarBot.y
        const distToLook = Math.hypot(dx, dy) || 1
        const distToGoal = Math.hypot(goal.x - lidarBot.x, goal.y - lidarBot.y)

        const desiredSpeed = distToGoal > 16 ? clamp(distToGoal * 0.9, 36, 94) : 0
        let vxTarget = (dx / distToLook) * desiredSpeed
        let vyTarget = (dy / distToLook) * desiredSpeed

        const rep = computeRepulsion(lidarBot.x, lidarBot.y, obstacles, 24)
        vxTarget += rep.x * 95
        vyTarget += rep.y * 95

        lidarBot.vx += (vxTarget - lidarBot.vx) * Math.min(1, dt * 4.2)
        lidarBot.vy += (vyTarget - lidarBot.vy) * Math.min(1, dt * 4.2)

        const speed = Math.hypot(lidarBot.vx, lidarBot.vy)
        if (speed > 100) {
            lidarBot.vx = (lidarBot.vx / speed) * 100
            lidarBot.vy = (lidarBot.vy / speed) * 100
        }

        lidarBot.x += lidarBot.vx * dt
        lidarBot.y += lidarBot.vy * dt
        const safe = pushOutsideRects(lidarBot.x, lidarBot.y, obstacles, OBSTACLE_PADDING, width, height)
        lidarBot.x = safe.x
        lidarBot.y = safe.y

        if (speed > 4) {
            const targetH = Math.atan2(lidarBot.vy, lidarBot.vx)
            lidarBot.heading = normalizeAngle(
                lidarBot.heading + normalizeAngle(targetH - lidarBot.heading) * Math.min(1, dt * 6),
            )
            const prev = lidarBot.trail[lidarBot.trail.length - 1]
            if (!prev || Math.hypot(lidarBot.x - prev.x, lidarBot.y - prev.y) > 5) {
                lidarBot.trail.push({ x: lidarBot.x, y: lidarBot.y })
                if (lidarBot.trail.length > 80) lidarBot.trail.shift()
            }
        }

        lidarBot.scanAngle = (lidarBot.scanAngle + dt * 2.1) % (Math.PI * 2)

        for (let i = lidarBot.hits.length - 1; i >= 0; i--) {
            lidarBot.hits[i].life -= dt * 0.6
            if (lidarBot.hits[i].life <= 0) {
                lidarBot.hits.splice(i, 1)
            }
        }
    }

    const drawLidar = (): void => {
        const rayCount = 36
        const maxRange = 290

        if (lidarBot.trail.length > 1) {
            for (let i = 1; i < lidarBot.trail.length; i++) {
                const alpha = (i / lidarBot.trail.length) * 0.24
                ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                ctx.lineWidth = 1.2
                ctx.beginPath()
                ctx.moveTo(lidarBot.trail[i - 1].x, lidarBot.trail[i - 1].y)
                ctx.lineTo(lidarBot.trail[i].x, lidarBot.trail[i].y)
                ctx.stroke()
            }
        }

        for (let i = 0; i < rayCount; i++) {
            const angle = lidarBot.scanAngle + (i / rayCount) * Math.PI * 2
            const dx = Math.cos(angle)
            const dy = Math.sin(angle)
            let closest = maxRange
            let hitSomething = false

            for (const r of obstacles) {
                const t = rayRectHit(lidarBot.x, lidarBot.y, dx, dy, r, closest)
                if (t !== null && t < closest) {
                    closest = t
                    hitSomething = true
                }
            }

            const endX = lidarBot.x + dx * closest
            const endY = lidarBot.y + dy * closest

            ctx.strokeStyle = hitSomething
                ? 'rgba(190, 242, 100, 0.2)'
                : 'rgba(190, 242, 100, 0.075)'
            ctx.lineWidth = 0.9
            ctx.beginPath()
            ctx.moveTo(lidarBot.x, lidarBot.y)
            ctx.lineTo(endX, endY)
            ctx.stroke()

            if (hitSomething && Math.random() < 0.42 && lidarBot.hits.length < 210) {
                lidarBot.hits.push({ x: endX, y: endY, life: 1 })
            }
        }

        for (const hit of lidarBot.hits) {
            ctx.fillStyle = `rgba(217, 249, 157, ${(hit.life * 0.7).toFixed(3)})`
            ctx.beginPath()
            ctx.arc(hit.x, hit.y, 2.1, 0, Math.PI * 2)
            ctx.fill()
        }

        ctx.save()
        ctx.translate(lidarBot.x, lidarBot.y)
        ctx.rotate(lidarBot.heading)
        ctx.fillStyle = 'rgba(190, 242, 100, 0.16)'
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.72)'
        ctx.lineWidth = 1.45
        ctx.beginPath()
        ctx.arc(0, 0, 9.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()

        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(9.5, 0)
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.88)'
        ctx.stroke()
        ctx.restore()
    }

    const stepSwarm = (dt: number): void => {
        if (drones.length === 0) return

        // Compute swarm centroid for shared A* global guidance
        let cx = 0
        let cy = 0
        for (const d of drones) {
            cx += d.x
            cy += d.y
        }
        const centroid = { x: cx / drones.length, y: cy / drones.length }
        const goal = getTargetFor(centroid)
        const goalMoved = Math.hypot(goal.x - swarmNav.lastGoal.x, goal.y - swarmNav.lastGoal.y)

        if (
            swarmNav.path.length === 0 ||
            goalMoved > 34 ||
            elapsed - swarmNav.lastPlanAt > 0.75
        ) {
            swarmNav.path = planGridPath(centroid, goal, obstacles, width, height)
            swarmNav.lastPlanAt = elapsed
            swarmNav.lastGoal = goal
        }

        for (let i = 0; i < drones.length; i++) {
            const drone = drones[i]
            const dronePos = { x: drone.x, y: drone.y }
            const lookahead = getLookaheadPoint(dronePos, swarmNav.path, 52, goal)

            // Smooth orbital formation offset around the lookahead/goal point
            const orbitAngle = elapsed * 0.75 + drone.orbitOffset
            const tx = lookahead.x + Math.cos(orbitAngle) * drone.orbitRadius
            const ty = lookahead.y + Math.sin(orbitAngle) * drone.orbitRadius

            const dx = tx - drone.x
            const dy = ty - drone.y
            const dist = Math.hypot(dx, dy) || 1
            let fx = (dx / dist) * clamp(dist * 0.85, 24, 92)
            let fy = (dy / dist) * clamp(dist * 0.85, 24, 92)

            // Gentle obstacle clearance
            const rep = computeRepulsion(drone.x, drone.y, obstacles, 30)
            fx += rep.x * 135
            fy += rep.y * 135

            // Inter-drone separation + velocity alignment
            for (let j = 0; j < drones.length; j++) {
                if (i === j) continue
                const other = drones[j]
                const sx = drone.x - other.x
                const sy = drone.y - other.y
                const sd = Math.hypot(sx, sy) || 1
                if (sd < 44) {
                    const push = ((44 - sd) / 44) * 125
                    fx += (sx / sd) * push
                    fy += (sy / sd) * push
                } else if (sd < 150) {
                    fx += other.vx * 0.14
                    fy += other.vy * 0.14
                }
            }

            drone.vx += (fx - drone.vx) * Math.min(1, dt * 3.8)
            drone.vy += (fy - drone.vy) * Math.min(1, dt * 3.8)

            const speed = Math.hypot(drone.vx, drone.vy)
            if (speed > 108) {
                drone.vx = (drone.vx / speed) * 108
                drone.vy = (drone.vy / speed) * 108
            }

            drone.x += drone.vx * dt
            drone.y += drone.vy * dt
            const safe = pushOutsideRects(drone.x, drone.y, obstacles, OBSTACLE_PADDING, width, height)
            drone.x = safe.x
            drone.y = safe.y
            drone.rotorPhase += dt * 22

            if (speed > 4) {
                const targetH = Math.atan2(drone.vy, drone.vx)
                drone.heading = normalizeAngle(
                    drone.heading + normalizeAngle(targetH - drone.heading) * Math.min(1, dt * 7),
                )
                const prev = drone.trail[drone.trail.length - 1]
                if (!prev || Math.hypot(drone.x - prev.x, drone.y - prev.y) > 5) {
                    drone.trail.push({ x: drone.x, y: drone.y })
                    if (drone.trail.length > 48) drone.trail.shift()
                }
            }
        }
    }

    const drawQuadcopter = (drone: DroneAgent): void => {
        ctx.save()
        ctx.translate(drone.x, drone.y)
        ctx.rotate(drone.heading)

        const arm = 7.2
        const rotorR = 3.6
        const arms: readonly [number, number][] = [
            [arm, -arm],
            [arm, arm],
            [-arm, -arm],
            [-arm, arm],
        ]

        // X-frame arms
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.52)'
        ctx.lineWidth = 1.25
        ctx.beginPath()
        ctx.moveTo(-arm, -arm)
        ctx.lineTo(arm, arm)
        ctx.moveTo(arm, -arm)
        ctx.lineTo(-arm, arm)
        ctx.stroke()

        // 4 spinning rotor discs + blades
        for (let i = 0; i < arms.length; i++) {
            const [rx, ry] = arms[i]
            ctx.fillStyle = 'rgba(190, 242, 100, 0.12)'
            ctx.strokeStyle = 'rgba(217, 249, 157, 0.55)'
            ctx.lineWidth = 0.9
            ctx.beginPath()
            ctx.arc(rx, ry, rotorR, 0, Math.PI * 2)
            ctx.fill()
            ctx.stroke()

            const bladeAngle = drone.rotorPhase * (i % 2 === 0 ? 1 : -1) + i
            ctx.strokeStyle = 'rgba(217, 249, 157, 0.65)'
            ctx.lineWidth = 0.8
            ctx.beginPath()
            ctx.moveTo(rx - Math.cos(bladeAngle) * 2.6, ry - Math.sin(bladeAngle) * 2.6)
            ctx.lineTo(rx + Math.cos(bladeAngle) * 2.6, ry + Math.sin(bladeAngle) * 2.6)
            ctx.stroke()
        }

        // Compact central chassis + forward nose LED
        ctx.fillStyle = 'rgba(190, 242, 100, 0.35)'
        ctx.strokeStyle = 'rgba(217, 249, 157, 0.8)'
        ctx.lineWidth = 1.1
        ctx.beginPath()
        ctx.roundRect(-3.2, -2.6, 6.4, 5.2, 1.5)
        ctx.fill()
        ctx.stroke()

        ctx.fillStyle = 'rgba(217, 249, 157, 0.95)'
        ctx.beginPath()
        ctx.arc(3.6, 0, 1.1, 0, Math.PI * 2)
        ctx.fill()

        ctx.restore()
    }

    const drawSwarm = (): void => {
        // Inter-drone mesh links
        for (let i = 0; i < drones.length; i++) {
            for (let j = i + 1; j < drones.length; j++) {
                const a = drones[i]
                const b = drones[j]
                const d = Math.hypot(a.x - b.x, a.y - b.y)
                if (d < 175) {
                    const alpha = (1 - d / 175) * 0.2
                    ctx.strokeStyle = `rgba(190, 242, 100, ${alpha.toFixed(3)})`
                    ctx.lineWidth = 0.95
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
                    const alpha = (i / drone.trail.length) * 0.2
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

    const frame = (now: number): void => {
        rafId = null
        if (document.hidden || !shouldAnimate()) return

        const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016
        lastTime = now
        elapsed += dt

        ctx.clearRect(0, 0, width, height)

        if (archetype === 'planner') {
            stepPlanner(dt)
            drawPlanner()
        } else if (archetype === 'lidar') {
            stepLidar(dt)
            drawLidar()
        } else {
            stepSwarm(dt)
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
    const handleScroll = (): void => {
        if (scrollQueued) return
        scrollQueued = true
        window.requestAnimationFrame(() => {
            scrollQueued = false
            refreshObstacles()
        })
    }

    window.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return
        pointer.x = e.clientX
        pointer.y = e.clientY
        pointer.inWindow = true
        pointer.lastMove = elapsed
    })

    document.documentElement.addEventListener('mouseleave', () => {
        pointer.inWindow = false
    })

    window.addEventListener('resize', handleResize, { passive: true })
    window.addEventListener('scroll', handleScroll, { passive: true })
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
