interface Point {
    x: number
    y: number
}

function clamp(v: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, v))
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t
}

function easeOutCubic(t: number): number {
    return 1 - (1 - t) ** 3
}

function easeInOutCubic(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

/** Analytical 2-link planar inverse kinematics (elbow-up/right bend) */
function solve2LinkIK(base: Point, target: Point, l1: number, l2: number, flip = 1): Point {
    const dx = target.x - base.x
    const dy = target.y - base.y
    const distRaw = Math.hypot(dx, dy)
    const dist = clamp(distRaw, Math.abs(l1 - l2) + 0.5, l1 + l2 - 0.5)

    const cosAngle = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1)
    const baseAngle = Math.atan2(dy, dx)
    const elbowAngle = baseAngle + flip * Math.acos(cosAngle)

    return {
        x: base.x + Math.cos(elbowAngle) * l1,
        y: base.y + Math.sin(elbowAngle) * l1,
    }
}

export function initNameArm(): void {
    const host = document.querySelector<HTMLElement>('[data-name-arm-host]')
    const firstName = host?.querySelector<HTMLElement>('[data-first-name]')
    const anchor = host?.querySelector<HTMLElement>('[data-arm-anchor]')
    const svg = host?.querySelector<SVGSVGElement>('[data-arm-svg]')
    if (!host || !firstName || !anchor || !svg) return

    const NS = 'http://www.w3.org/2000/svg'
    const makeEl = <K extends keyof SVGElementTagNameMap>(
        tag: K,
        attrs: Record<string, string>,
    ): SVGElementTagNameMap[K] => {
        const el = document.createElementNS(NS, tag)
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
        return el
    }

    const armGroup = makeEl('g', { opacity: '0' })
    const link1 = makeEl('line', {
        stroke: '#d9f99d',
        'stroke-width': '3.4',
        'stroke-linecap': 'round',
    })
    const link2 = makeEl('line', {
        stroke: '#d9f99d',
        'stroke-width': '2.8',
        'stroke-linecap': 'round',
    })
    const baseJoint = makeEl('circle', { r: '2.5', fill: '#0c0a09', stroke: '#d9f99d', 'stroke-width': '1.6' })
    const elbowJoint = makeEl('circle', { r: '2.6', fill: '#0c0a09', stroke: '#d9f99d', 'stroke-width': '1.6' })
    const wristJoint = makeEl('circle', { r: '2.1', fill: '#d9f99d' })
    const jawTop = makeEl('line', { stroke: '#ecfccb', 'stroke-width': '1.9', 'stroke-linecap': 'round' })
    const jawBot = makeEl('line', { stroke: '#ecfccb', 'stroke-width': '1.9', 'stroke-linecap': 'round' })

    armGroup.append(link1, link2, jawTop, jawBot, baseJoint, elbowJoint, wristJoint)
    svg.appendChild(armGroup)

    // Animation progress p in [0, 1]:
    // 0.00 -> 0.25: unfold out of the 'l'
    // 0.25 -> 0.58: reach over to grab the right edge of 'Tancrède'
    // 0.58 -> 0.68: close gripper
    // 0.68 -> 1.00: tug 'Tancrède' gently to the right!
    let progress = 0
    let targetProgress = 0
    let rafId: number | null = null
    let lastTime = 0

    // Cached geometry measured relative to host on hover start
    let base: Point = { x: 0, y: 0 }
    let lTop: Point = { x: 0, y: 0 }
    let grabStart: Point = { x: 0, y: 0 }
    let grabEnd: Point = { x: 0, y: 0 }
    let pullDelta = 24
    let l1 = 28
    let l2 = 26

    const measure = (): void => {
        const prevTransform = firstName.style.transform
        firstName.style.transform = ''

        const hostRect = host.getBoundingClientRect()
        const anchorRect = anchor.getBoundingClientRect()
        const firstRect = firstName.getBoundingClientRect()

        firstName.style.transform = prevTransform

        const anchorCenterX = anchorRect.left - hostRect.left + anchorRect.width * 0.5
        base = {
            x: anchorCenterX,
            y: anchorRect.top - hostRect.top + 3,
        }
        lTop = {
            x: anchorCenterX,
            y: anchorRect.top - hostRect.top - 1,
        }

        const firstRight = firstRect.right - hostRect.left
        const firstMidY = firstRect.top - hostRect.top + firstRect.height * 0.54
        const availableRight = Math.max(12, anchorCenterX - firstRight - 8)
        pullDelta = clamp(availableRight * 0.65, 14, 30)

        grabStart = { x: firstRight + 3, y: firstMidY }
        grabEnd = { x: firstRight + 3 + pullDelta, y: firstMidY }

        const maxReach = Math.max(
            Math.hypot(grabStart.x - base.x, grabStart.y - base.y),
            Math.hypot(grabEnd.x - base.x, grabEnd.y - base.y),
        )
        l1 = Math.max(24, maxReach * 0.64)
        l2 = Math.max(22, maxReach * 0.62)
    }

    const render = (): void => {
        const p = progress
        if (p <= 0.002) {
            armGroup.setAttribute('opacity', '0')
            firstName.style.transform = ''
            return
        }

        // Keep the 'l' fully visible and unfold the arm cleanly from its top
        const morph = clamp(p / 0.16, 0, 1)
        armGroup.setAttribute('opacity', morph.toFixed(3))

        let ee: Point
        let gripOpen = 1 // 1 = open, 0 = closed
        let shiftX = 0

        if (p < 0.25) {
            // Unfold slightly upward out of the 'l'
            const t = easeOutCubic(p / 0.25)
            ee = {
                x: lerp(lTop.x, lTop.x + 6, t),
                y: lerp(lTop.y, lTop.y - 12, t),
            }
            gripOpen = lerp(0.1, 1, t)
        } else if (p < 0.58) {
            // Arc smoothly over to the right edge of 'Tancrède'
            const t = easeInOutCubic((p - 0.25) / 0.33)
            const midArc: Point = {
                x: (lTop.x + 6 + grabStart.x) * 0.5 + 8,
                y: Math.min(lTop.y - 14, grabStart.y - 14),
            }
            const omt = 1 - t
            ee = {
                x: omt * omt * (lTop.x + 6) + 2 * omt * t * midArc.x + t * t * grabStart.x,
                y: omt * omt * (lTop.y - 12) + 2 * omt * t * midArc.y + t * t * grabStart.y,
            }
            gripOpen = 1
        } else if (p < 0.68) {
            // Snap tiny gripper closed onto the 'e'
            const t = easeOutCubic((p - 0.58) / 0.1)
            ee = grabStart
            gripOpen = 1 - t
        } else {
            // Pull 'Tancrède' playfully to the right!
            const t = easeInOutCubic((p - 0.68) / 0.32)
            shiftX = pullDelta * t
            ee = {
                x: lerp(grabStart.x, grabEnd.x, t),
                y: grabStart.y,
            }
            gripOpen = 0
        }

        firstName.style.transform = shiftX > 0.05 ? `translateX(${shiftX.toFixed(2)}px)` : ''

        // Solve 2-link IK with elbow flipped up & out to the right
        const elbow = solve2LinkIK(base, ee, l1, l2, 1)

        link1.setAttribute('x1', base.x.toFixed(1))
        link1.setAttribute('y1', base.y.toFixed(1))
        link1.setAttribute('x2', elbow.x.toFixed(1))
        link1.setAttribute('y2', elbow.y.toFixed(1))

        link2.setAttribute('x1', elbow.x.toFixed(1))
        link2.setAttribute('y1', elbow.y.toFixed(1))
        link2.setAttribute('x2', ee.x.toFixed(1))
        link2.setAttribute('y2', ee.y.toFixed(1))

        baseJoint.setAttribute('cx', base.x.toFixed(1))
        baseJoint.setAttribute('cy', base.y.toFixed(1))
        elbowJoint.setAttribute('cx', elbow.x.toFixed(1))
        elbowJoint.setAttribute('cy', elbow.y.toFixed(1))
        wristJoint.setAttribute('cx', ee.x.toFixed(1))
        wristJoint.setAttribute('cy', ee.y.toFixed(1))

        // Tiny 2-finger gripper pointing slightly left toward 'Tancrède'
        const wristAngle = Math.atan2(ee.y - elbow.y, ee.x - elbow.x)
        const spread = lerp(0.28, 0.72, gripOpen)
        const jawLen = 6.2 * clamp(p / 0.2, 0, 1)

        jawTop.setAttribute('x1', ee.x.toFixed(1))
        jawTop.setAttribute('y1', ee.y.toFixed(1))
        jawTop.setAttribute('x2', (ee.x + Math.cos(wristAngle - spread) * jawLen).toFixed(1))
        jawTop.setAttribute('y2', (ee.y + Math.sin(wristAngle - spread) * jawLen).toFixed(1))

        jawBot.setAttribute('x1', ee.x.toFixed(1))
        jawBot.setAttribute('y1', ee.y.toFixed(1))
        jawBot.setAttribute('x2', (ee.x + Math.cos(wristAngle + spread) * jawLen).toFixed(1))
        jawBot.setAttribute('y2', (ee.y + Math.sin(wristAngle + spread) * jawLen).toFixed(1))
    }

    const tick = (now: number): void => {
        rafId = null
        const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016
        lastTime = now

        const speed = targetProgress > progress ? 0.92 : 1.35
        if (Math.abs(targetProgress - progress) < 0.004) {
            progress = targetProgress
            render()
            return
        }

        progress += Math.sign(targetProgress - progress) * Math.min(Math.abs(targetProgress - progress), speed * dt)
        render()
        rafId = window.requestAnimationFrame(tick)
    }

    const kick = (): void => {
        if (rafId !== null) return
        lastTime = 0
        rafId = window.requestAnimationFrame(tick)
    }

    host.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return
        measure()
        targetProgress = 1
        kick()
    })

    host.addEventListener('pointerleave', () => {
        targetProgress = 0
        kick()
    })
}
