// The drawer from above, its front at the bottom: what goes in it is dragged about, and a side or corner dragged resizes.
// Arrow keys move the chosen one; the window's own Undo, Delete, Duplicate and Rotate work on it while this is open.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronDown } from 'lucide-react'
import { catalogue, CELL, cornerOf, inCells, movedTo, platesOf, resizedTo, roomOf, type Drawer, type DrawerItem, type Thing } from '@/shared/organizer'
import { Btn, cx, Menu, MenuContent, MenuItem, MenuTrigger } from '../ui'

const thingGroups = [...new Set(catalogue.map((thing) => thing.group))]
const SIDES: [number, number, string][] = [[-1, -1, 'nesw'], [0, -1, 'ns'], [1, -1, 'nwse'], [-1, 0, 'ew'], [1, 0, 'ew'], [-1, 1, 'nwse'], [0, 1, 'ns'], [1, 1, 'nesw']]
/** Room round the drawer for its sizes, and how near a side pulls, in px. */
const MARGIN = 26
const REACH = 7

interface Drag { id: string; sides?: [number, number]; from: [number, number]; item: DrawerItem; now: DrawerItem }

export function OrganizerPlan({ drawer, chosen, problems, busy, length, onChoose, onChange, onAdd }: {
  drawer: Drawer
  chosen?: string
  /** What is wrong, by item. */
  problems: Map<string, string>
  busy: boolean
  /** A length in the units shown. */
  length: (mm: number) => string
  onChoose: (id?: string) => void
  onChange: (item: DrawerItem) => void
  onAdd: (thing: Thing) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ width: 400, height: 400 })
  const [drag, setDrag] = useState<Drag>()
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: entry.contentRect.height }))
    watch.observe(svg.current!)
    return () => watch.disconnect()
  }, [])
  const scale = Math.max(0.05, Math.min((size.width - 2 * MARGIN) / drawer.width, (size.height - 2 * MARGIN) / drawer.depth))
  const left = (size.width - drawer.width * scale) / 2
  const front = (size.height + drawer.depth * scale) / 2
  // From the room's own mm to the screen, where up is further back.
  const corner = cornerOf(drawer)
  const px = (x: number) => left + (x + corner.x) * scale
  const py = (y: number) => front - (y + corner.y) * scale
  const room = roomOf(drawer)

  const start = (event: ReactPointerEvent<SVGElement>, item: DrawerItem, sides?: [number, number]) => {
    if (event.button !== 0 || busy) return
    event.stopPropagation()
    svg.current!.setPointerCapture(event.pointerId)
    onChoose(item.id)
    setDrag({ id: item.id, sides, from: [event.clientX, event.clientY], item, now: item })
  }
  const move = (event: ReactPointerEvent) => {
    if (!drag) return
    const { item, sides } = drag
    const [dx, dy] = [(event.clientX - drag.from[0]) / scale, (drag.from[1] - event.clientY) / scale]
    // Under a few px it is still a click.
    if (drag.now === item && Math.hypot(dx, dy) * scale < 3) return
    // Alt goes where the pointer does, past the neighbours.
    const reach = event.altKey ? 0 : REACH / scale
    setDrag({ ...drag, now: sides ? resizedTo(drawer, item, sides, item.x + dx + (sides[0] > 0 ? item.width : 0), item.y + dy + (sides[1] > 0 ? item.depth : 0), reach)
      : movedTo(drawer, item, item.x + dx, item.y + dy, reach) })
  }
  const finish = () => {
    if (drag && drag.now !== drag.item) onChange(drag.now)
    setDrag(undefined)
  }
  const shown = drag ? drawer.items.map((item) => item.id === drag.id ? drag.now : item) : drawer.items
  const active = shown.find((item) => item.id === chosen)
  const status = active ? problems.get(active.id) : undefined

  return (
    <section aria-label="Drawer plan" className="flex min-h-0 min-w-0 flex-1 flex-col border-r border-border bg-panel-2 max-[1000px]:flex-[2] max-[1000px]:border-b max-[1000px]:border-r-0"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && drag) { event.preventDefault(); setDrag(undefined); return }
        const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[event.key]
        if (!way || !active || busy || drag || event.target instanceof HTMLButtonElement) return
        event.preventDefault()
        const step = inCells(drawer) ? CELL : event.shiftKey ? 10 : 1
        onChange(movedTo(drawer, active, active.x + way[0] * step, active.y + way[1] * step, 0))
      }}>
      <div role="toolbar" aria-label="Add to the drawer" className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border bg-panel px-2 py-1.5 text-xs">
        <span className="mr-1 text-text-2">Add</span>
        {thingGroups.map((group) => <Menu key={group}>
          <MenuTrigger asChild><Btn size="sm" variant="ghost" disabled={busy}>{group}<ChevronDown className="size-3" aria-hidden /></Btn></MenuTrigger>
          <MenuContent>{catalogue.filter((thing) => thing.group === group).map((thing) =>
            <MenuItem key={thing.label} onSelect={() => onAdd(thing)}>{thing.label}</MenuItem>)}</MenuContent>
        </Menu>)}
      </div>
      <svg ref={svg} role="group" aria-label={`Drawer, ${length(drawer.width)} × ${length(drawer.depth)}, ${drawer.items.length} ${drawer.items.length === 1 ? 'part' : 'parts'}`}
        className="min-h-0 w-full flex-1 touch-none select-none"
        onPointerDown={(event) => { if (event.button === 0) onChoose() }} onPointerMove={move} onPointerUp={finish} onPointerCancel={() => setDrag(undefined)}>
        <rect x={left} y={front - drawer.depth * scale} width={drawer.width * scale} height={drawer.depth * scale} className="fill-panel stroke-border-strong" strokeWidth={2} />
        <rect x={px(0)} y={py(room.depth)} width={room.width * scale} height={room.depth * scale} className="fill-none stroke-border" strokeDasharray="3 3" />
        {inCells(drawer) && <path className="fill-none stroke-border" d={[...Array.from({ length: room.width / CELL - 1 }, (_, i) => `M${px((i + 1) * CELL)} ${py(0)}V${py(room.depth)}`),
          ...Array.from({ length: room.depth / CELL - 1 }, (_, i) => `M${px(0)} ${py((i + 1) * CELL)}H${px(room.width)}`)].join('')} />}
        {/* Where the baseplate is cut into pieces. */}
        {platesOf(drawer).length > 1 && platesOf(drawer).map(({ x, y, columns, rows }) => <rect key={`${x},${y}`} x={px(x * CELL)} y={py((y + rows) * CELL)}
          width={columns * CELL * scale} height={rows * CELL * scale} className="fill-none stroke-text-3" strokeWidth={1.5} strokeDasharray="7 4" />)}
        <text x={left + drawer.width * scale / 2} y={front + 17} textAnchor="middle" className="fill-text-2 text-[11px]">Front · {length(drawer.width)}</text>
        <text transform={`translate(${left - 9} ${front - drawer.depth * scale / 2}) rotate(-90)`} textAnchor="middle" className="fill-text-2 text-[11px]">{length(drawer.depth)}</text>
        {!shown.length && <text x={size.width / 2} y={size.height / 2} textAnchor="middle" className="fill-text-2 text-[13px]">Add something from the menus above.</text>}
        {shown.map((item) => {
          const on = item.id === chosen
          const wrong = problems.get(item.id)
          const [x, y, w, h] = [px(item.x), py(item.y + item.depth), item.width * scale, item.depth * scale]
          const cell = [(item.width - drawer.wall) / item.columns, (item.depth - drawer.wall) / item.rows]
          // Hundreds of pockets are a grey block at any size they'd be drawn.
          const places = item.columns * item.rows > 400 ? [] : Array.from({ length: item.columns * item.rows }, (_, i) =>
            [item.x + drawer.wall + cell[0] * (i % item.columns), item.y + drawer.wall + cell[1] * Math.floor(i / item.columns)])
          const name = item.name ?? item.label
          const upright = h > w && w < 60
          const letters = Math.floor((upright ? h : w) / 6.5)
          return <g key={item.id} role="button" tabIndex={0} aria-pressed={on} aria-label={`${name}, ${length(item.width)} × ${length(item.depth)}${wrong ? `. ${wrong}` : ''}`}
            data-item={item.id} data-wrong={wrong ? 'true' : undefined} className="group cursor-move outline-none" onPointerDown={(event) => start(event, item)}
            onFocus={() => { if (!on) onChoose(item.id) }}>
            <title>{wrong ?? name}</title>
            <rect x={x} y={y} width={w} height={h} rx={Math.min(drawer.corner * scale, w / 2, h / 2)} strokeWidth={on ? 2 : 1}
              className={cx(wrong ? 'fill-danger/20 stroke-danger' : on ? 'fill-accent-soft stroke-accent' : 'fill-hover stroke-border-strong', 'group-focus-visible:stroke-[3]')} />
            {places.map(([cx0, cy0], i) => {
              const [cw, ch] = [cell[0] - drawer.wall, cell[1] - drawer.wall]
              const pocket = 'pointer-events-none fill-panel stroke-border-strong'
              if (item.kind === 'bin') return <rect key={i} x={px(cx0)} y={py(cy0 + ch)} width={Math.max(0, cw * scale)} height={Math.max(0, ch * scale)} rx={2} className={pocket} />
              const [a, b] = [item.across! + item.clearance!, item.along! + item.clearance!]
              const [mx, my] = [px(cx0 + cw / 2), py(cy0 + ch / 2)]
              return item.pocket === 'round' ? <circle key={i} cx={mx} cy={my} r={a / 2 * scale} className={pocket} />
                : <rect key={i} x={mx - a / 2 * scale} y={my - b / 2 * scale} width={a * scale} height={b * scale} rx={1} className={pocket} />
            })}
            {letters >= 3 && Math.min(w, h) >= 12 && <text transform={`translate(${x + w / 2} ${y + h / 2})${upright ? ' rotate(-90)' : ''}`} textAnchor="middle" dominantBaseline="central"
              className={cx('pointer-events-none stroke-panel text-[11px] font-medium', wrong ? 'fill-danger' : 'fill-text')} strokeWidth={3} paintOrder="stroke">
              {name.length > letters ? `${name.slice(0, letters - 1)}…` : name}</text>}
          </g>
        })}
        {active && SIDES.map(([sx, sy, cursor]) => {
          const [w, h] = [active.width * scale, active.depth * scale]
          if ((!sx && w < 34) || (!sy && h < 34)) return null
          const [x, y] = [px(active.x + active.width * (sx + 1) / 2), py(active.y + active.depth * (sy + 1) / 2)]
          return <g key={`${sx}${sy}`} data-handle={`${sx},${sy}`} style={{ cursor: `${cursor}-resize` }} onPointerDown={(event) => start(event, active, [sx, sy])}>
            <rect x={x - 8} y={y - 8} width={16} height={16} className="fill-transparent" />
            <rect x={x - 3.5} y={y - 3.5} width={7} height={7} rx={1.5} className="fill-panel stroke-accent" strokeWidth={1.5} />
          </g>
        })}
      </svg>
      <p className={cx('shrink-0 truncate border-t border-border px-3 py-1.5 text-xs', status ? 'text-danger' : 'text-text-2')}>
        {active ? `${active.name ?? active.label}: ${length(active.width)} × ${length(active.depth)} × ${length(active.height)}${status ? `. ${status}` : ''}`
          : drawer.items.length ? 'Drag to move, or drag a side to resize. Arrow keys nudge, R turns, Delete removes.' : `Inside the drawer: ${length(drawer.width)} × ${length(drawer.depth)}.`}</p>
    </section>
  )
}
