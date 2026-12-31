import { useCallback, useEffect, useRef, useState } from 'react'
import type { DoubtfulFace, FaceGroup, FaceGroups, FaceMatch, GroupFace, Person, PersonPhoto, ScanProgress, UnconfirmedFace } from '../../shared/types'
import { faceCrop, type FaceBox } from '../../shared/crop'
import { withGroupLeft } from '../../shared/groups'
import { toggleSelection } from '../../shared/selection'
import { isOffline } from '../../shared/offline'
import { api, inBatches, q, setOffline } from './api'

type Busy = (fn: () => Promise<void>) => Promise<void>

/** Runs one action at a time and turns its error into a message. */
function useBusy(): { busy: boolean; error: string; run: Busy } {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run: Busy = useCallback(async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run }
}

function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [last, setLast] = useState<string | null>(null)
  return {
    selected,
    toggle: (id: string, shift: boolean) => {
      setSelected(toggleSelection(ids, selected, last, id, shift))
      setLast(id)
    },
    all: () => setSelected(new Set(ids)),
    clear: () => setSelected(new Set())
  }
}

interface Tile {
  id: string
  uri: string | null
  /** Show only this face instead of the whole photo. */
  face?: { uri: string; box: FaceBox }
  caption?: string
  chips?: { label: string; onClick: () => void }[]
}

/** Only the face: the picture is placed inside the square tile once its size is known. */
function FaceImage({ uri, box }: { uri: string; box: FaceBox }): React.JSX.Element {
  const [crop, setCrop] = useState<{ width: number; left: number; top: number } | null>(null)
  return (
    <img
      src={uri}
      alt=""
      loading="lazy"
      decoding="async"
      onLoad={(e) => setCrop(faceCrop(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight, box))}
      className={`absolute max-w-none ${crop ? '' : 'size-full opacity-0'}`}
      style={crop ? { width: `${crop.width}%`, left: `${crop.left}%`, top: `${crop.top}%` } : undefined}
    />
  )
}

function TileGrid({
  tiles,
  selected,
  onToggle
}: {
  tiles: Tile[]
  selected: Set<string>
  onToggle: (id: string, shift: boolean) => void
}): React.JSX.Element {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3">
      {tiles.map((t) => {
        const on = selected.has(t.id)
        return (
          <li key={t.id} className="flex flex-col gap-1.5">
            <button
              aria-pressed={on}
              aria-label={t.caption ? `Seleccionar ${t.caption}` : 'Seleccionar'}
              onClick={(e) => onToggle(t.id, e.shiftKey)}
              className={`relative aspect-square overflow-hidden rounded-lg bg-white/5 ring-2 transition ${
                on ? 'ring-violet-500' : 'ring-transparent hover:ring-white/20'
              }`}
            >
              {t.face ? (
                <FaceImage {...t.face} />
              ) : (
                t.uri && <img src={t.uri} alt="" loading="lazy" className="size-full object-cover" />
              )}
              {on && (
                <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-violet-500 text-xs font-bold text-(--onPrimary)">
                  ✓
                </span>
              )}
            </button>
            {t.caption && <p className="truncate text-xs text-neutral-500">{t.caption}</p>}
            {t.chips && t.chips.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {t.chips.map((c) => (
                  <button
                    key={c.label}
                    onClick={c.onClick}
                    className="rounded-full bg-white/5 px-2 py-0.5 text-xs text-neutral-300 ring-1 ring-white/10 hover:bg-violet-500/20 hover:text-white"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Bottom bar for the selected faces: name them (Enter) or ignore them. */
function AssignBar({
  count,
  names,
  busy,
  fixedName,
  onAssign,
  onIgnore,
  onClear,
  extra
}: {
  count: number
  names: string[]
  busy: boolean
  /** In a person's "find more", the name is already known. */
  fixedName?: string
  onAssign: (name: string) => void
  onIgnore: () => void
  onClear: () => void
  /** One more action, shown next to Ignorar. */
  extra?: { label: string; onClick: () => void }
}): React.JSX.Element | null {
  const [name, setName] = useState('')
  if (count === 0) return null
  const target = (fixedName ?? name).trim()
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (target) onAssign(target)
        setName('')
      }}
      className="sticky bottom-4 mx-auto mt-6 flex max-w-2xl items-center gap-2 rounded-full bg-neutral-900/95 p-2 pl-5 shadow-lg ring-1 ring-white/10 backdrop-blur"
    >
      <span className="shrink-0 text-sm text-neutral-400">{count} seleccionadas</span>
      {fixedName === undefined && (
        <>
          <label htmlFor="assign-name" className="sr-only">
            Nombre de la persona
          </label>
          <input
            id="assign-name"
            className="field"
            list="people-names"
            placeholder="¿Quién es? (Enter)"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <datalist id="people-names">
            {names.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </>
      )}
      <button className="btn-accent shrink-0" disabled={busy || !target}>
        {fixedName ? `Es ${fixedName}` : 'Asignar'}
      </button>
      {extra && (
        <button type="button" className="btn shrink-0" disabled={busy} onClick={extra.onClick}>
          {extra.label}
        </button>
      )}
      <button type="button" className="btn shrink-0" disabled={busy} onClick={onIgnore}>
        Ignorar
      </button>
      <button type="button" className="icon" aria-label="Quitar selección" onClick={onClear}>
        ✕
      </button>
    </form>
  )
}

/** Offline is not shown here: the app-wide "Sin conexión" notice covers it. */
function ErrorLine({ error }: { error: string }): React.JSX.Element | null {
  return error && !isOffline(error) ? (
    <p role="alert" className="mb-4 rounded-lg bg-red-500/10 px-4 py-2 text-sm text-red-400">
      {error}
    </p>
  ) : null
}

const confirmAs = (personName: string) => ({ personName, confirmed: true })
const IGNORE = { ignored: true }

/** "¿Quién es?": the server groups unnamed faces that look alike; open one, take out who doesn't fit, name it. */
function Groups({ names, onChanged }: { names: string[]; onChanged: () => void }): React.JSX.Element {
  const [data, setData] = useState<FaceGroups | null>(null)
  const [open, setOpen] = useState<FaceGroup | null>(null)
  const [notice, setNotice] = useState('')
  const { busy, error, run } = useBusy()

  /** Bumped on every return from a group: a list asked for before it still has the faces just named. */
  const returns = useRef(0)
  const load = useCallback(
    () =>
      run(async () => {
        const asked = returns.current
        const next = await api<FaceGroups>('GET', '/faces/groups')
        if (asked !== returns.current) return
        setData(next)
        // No groups at all: the server restarted and lost them, so that group was not empty after all.
        if (!next.ready) setNotice('')
      }),
    [run]
  )
  /** Back from a group: fix that group on screen right away, then check the rest in the background. */
  const back = (left: number | null, alreadyNamed = false): void => {
    if (open && left !== null) setData((d) => d && { ...d, groups: withGroupLeft(d.groups, open.key, left) })
    setOpen(null)
    returns.current++
    if (alreadyNamed) setNotice('Las caras de ese grupo ya tenían nombre (se nombraron solas); lo quité de la lista.')
    void load()
  }
  useEffect(() => {
    load()
  }, [load])
  // While the server is still grouping, ask again every few seconds.
  const waiting = !!data && (!data.ready || data.updating)
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(load, 5000)
    return () => clearInterval(timer)
  }, [waiting, load])

  return (
    <>
      {open && <GroupView key={open.key} group={open} names={names} onChanged={onChanged} onBack={back} />}
      {/* Stays mounted while a group is open: coming back shows it at once, pictures already loaded. */}
      <div hidden={!!open}>
        <ErrorLine error={error} />
        {notice && <p className="mb-4 text-sm text-neutral-400">{notice}</p>}
        {data && !data.ready && (
          <p className="text-sm text-neutral-400">Agrupando las caras parecidas… la primera vez tarda un par de minutos.</p>
        )}
        {data?.ready && (
          <>
            <div className="mb-6 flex items-center gap-3 text-sm text-neutral-400">
              <span>
                {data.groups.length === 0
                  ? 'No hay grupos por nombrar.'
                  : `${data.groups.length === 1 ? '1 grupo' : `${data.groups.length} grupos`} de caras parecidas sin nombre. Abre uno, quita las que no sean y ponle nombre.`}
              </span>
              {data.updating && <span>Agrupando caras nuevas…</span>}
              <button className="btn" onClick={load} disabled={busy}>
                Recargar
              </button>
            </div>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-6">
              {data.groups.map((g) => (
                <li key={g.key}>
                  <button
                    onClick={() => {
                      setNotice('')
                      setOpen(g)
                    }}
                    className="group flex w-full flex-col items-center gap-2"
                  >
                    <span className="relative aspect-square w-full overflow-hidden rounded-full bg-white/5 ring-2 ring-transparent transition group-hover:ring-violet-500">
                      <FaceImage uri={g.faceUri} box={g.box} />
                    </span>
                    <span className="w-full truncate text-center text-sm font-medium">
                      {g.suggestion ? `¿Es ${g.suggestion}?` : '¿Quién es?'}
                    </span>
                    <span className="text-xs text-neutral-500">{g.size} caras</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  )
}

function GroupView({
  group,
  names,
  onBack,
  onChanged
}: {
  group: FaceGroup
  names: string[]
  /** How many faces of the group are left without a name (null: not known yet); alreadyNamed: none were left on arrival. */
  onBack: (left: number | null, alreadyNamed?: boolean) => void
  onChanged: () => void
}): React.JSX.Element {
  const [faces, setFaces] = useState<GroupFace[] | null>(null)
  const { busy, error, run } = useBusy()
  const sel = useSelection(faces?.map((f) => f.id) ?? [])

  useEffect(() => {
    run(async () => setFaces(await api('GET', `/faces/groups/${q(group.key)}`)))
  }, [run, group.key])
  // All chosen to start: the user only takes out the faces of someone else. Nothing left (named
  // automatically meanwhile): straight back to the list.
  const loaded = faces !== null
  useEffect(() => {
    if (!faces) return
    if (faces.length === 0) onBack(0, true)
    else sel.all()
    // once, when the faces arrive (sel changes every render)
  }, [loaded])

  const apply = (data: { personName: string } | { ignored: true }): Promise<void> =>
    run(async () => {
      await api('POST', '/faces/update-many', { ids: [...sel.selected], ...data })
      onChanged()
      const left = (faces ?? []).filter((f) => !sel.selected.has(f.id))
      sel.clear()
      if (left.length === 0) onBack(0)
      else setFaces(left)
    })

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button className="icon" aria-label="Volver a los grupos" onClick={() => onBack(faces?.length ?? null)}>
          ←
        </button>
        <h2 className="font-display text-2xl">{group.suggestion ? `¿Es ${group.suggestion}?` : '¿Quién es?'}</h2>
        {faces && (
          <span className="text-sm text-neutral-500">
            {faces.length === 1 ? '1 cara' : `${faces.length} caras`} · quita las que no sean de la misma persona y ponle nombre
          </span>
        )}
      </div>
      <ErrorLine error={error} />
      {!faces && busy && <p className="text-sm text-neutral-400">Cargando caras…</p>}
      {faces && (
        <TileGrid
          selected={sel.selected}
          onToggle={sel.toggle}
          tiles={faces.map((f) => ({ id: f.id, uri: null, face: { uri: f.faceUri, box: f.box } }))}
        />
      )}
      <AssignBar
        count={sel.selected.size}
        names={names}
        busy={busy}
        onAssign={(personName) => apply({ personName })}
        onIgnore={() => apply({ ignored: true })}
        onClear={sel.clear}
        extra={
          group.suggestion
            ? { label: `Es ${group.suggestion}`, onClick: () => apply({ personName: group.suggestion as string }) }
            : undefined
        }
      />
    </>
  )
}

const CHECKED = { checked: true }

/** Named faces the engine doubts, one person at a time (so whole groups, like the dogs, can be left alone). */
function Doubtful({ names, onChanged }: { names: string[]; onChanged: () => void }): React.JSX.Element {
  const [faces, setFaces] = useState<DoubtfulFace[] | null>(null)
  const [who, setWho] = useState<string | null>(null)
  const { busy, error, run } = useBusy()
  const counts = new Map<string, number>()
  for (const f of faces ?? []) counts.set(f.personName, (counts.get(f.personName) ?? 0) + 1)
  const people = [...counts].sort((a, b) => b[1] - a[1])
  const person = who && counts.has(who) ? who : (people[0]?.[0] ?? null)
  // Faces that look like someone else first: those have an answer ready.
  const shown = (faces ?? [])
    .filter((f) => f.personName === person)
    .sort((a, b) => Number(!a.suggestion) - Number(!b.suggestion))
  const sel = useSelection(shown.map((f) => f.id))

  const load = useCallback(() => run(async () => setFaces(await api('GET', '/faces/doubtful'))), [run])
  useEffect(() => {
    load()
  }, [load])

  const patch = (ids: string[], data: object): Promise<void> =>
    run(async () => {
      try {
        await inBatches(ids, (id) => api('PATCH', `/faces/${id}`, data))
        const done = new Set(ids)
        setFaces((f) => f?.filter((x) => !done.has(x.id)) ?? null)
        sel.clear()
        onChanged()
      } catch (e) {
        await load()
        throw e
      }
    })

  if (!faces)
    return (
      <>
        <ErrorLine error={error} />
        {busy && <p className="text-sm text-neutral-400">Revisando todos los nombres… (tarda unos segundos)</p>}
      </>
    )
  return (
    <>
      <ErrorLine error={error} />
      {people.length === 0 ? (
        <div className="flex items-center gap-3 text-sm text-neutral-400">
          <span>No hay nombres dudosos.</span>
          <button className="btn" onClick={load} disabled={busy}>
            Recargar
          </button>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            {people.map(([name, n]) => (
              <button
                key={name}
                aria-pressed={name === person}
                onClick={() => {
                  setWho(name)
                  sel.clear()
                }}
                className={`rounded-full px-3 py-1 text-sm ring-1 ${
                  name === person ? 'bg-violet-500/20 text-white ring-violet-500' : 'text-neutral-300 ring-white/10 hover:bg-white/5'
                }`}
              >
                {name} ({n})
              </button>
            ))}
          </div>
          <div className="mb-4 flex items-center gap-3 text-sm text-neutral-400">
            <span>
              Caras con el nombre {person} que al motor no le cuadran. Confirma, corrige o ignora; Shift+clic para un rango.
            </span>
            <button className="btn" onClick={sel.all}>
              Seleccionar todas
            </button>
            <button className="btn" onClick={load} disabled={busy}>
              Recargar
            </button>
          </div>
          <TileGrid
            selected={sel.selected}
            onToggle={sel.toggle}
            tiles={shown.map((f) => ({
              id: f.id,
              uri: null,
              face: { uri: f.faceUri, box: f.box },
              caption: f.suggestion ? `Se parece a ${f.suggestion}` : 'El motor nuevo no ve una cara aquí',
              chips: [
                ...(f.suggestion
                  ? [{ label: `Es ${f.suggestion}`, onClick: () => patch([f.id], confirmAs(f.suggestion as string)) }]
                  : []),
                { label: `Sí es ${f.personName}`, onClick: () => patch([f.id], CHECKED) }
              ]
            }))}
          />
        </>
      )}
      <AssignBar
        count={sel.selected.size}
        names={names}
        busy={busy}
        onAssign={(name) => patch([...sel.selected], confirmAs(name))}
        onIgnore={() => patch([...sel.selected], IGNORE)}
        onClear={sel.clear}
        extra={person ? { label: `Sí es ${person}`, onClick: () => patch([...sel.selected], CHECKED) } : undefined}
      />
    </>
  )
}

function Review({ names, onChanged }: { names: string[]; onChanged: () => void }): React.JSX.Element {
  const [faces, setFaces] = useState<UnconfirmedFace[] | null>(null)
  const { busy, error, run } = useBusy()
  const sel = useSelection(faces?.map((f) => f.id) ?? [])

  const load = useCallback(() => run(async () => setFaces(await api('GET', '/faces/unconfirmed'))), [run])
  useEffect(() => {
    load()
  }, [load])

  const patch = (ids: string[], data: object): Promise<void> =>
    run(async () => {
      try {
        await inBatches(ids, (id) => api('PATCH', `/faces/${id}`, data))
        const done = new Set(ids)
        setFaces((f) => f?.filter((x) => !done.has(x.id)) ?? null)
        sel.clear()
        onChanged()
      } catch (e) {
        await load() // some may have gone through: show what's really left
        throw e
      }
    })

  if (!faces) return <ErrorLine error={error} />
  return (
    <>
      <ErrorLine error={error} />
      <div className="mb-4 flex items-center gap-3 text-sm text-neutral-400">
        <span>
          {faces.length === 0
            ? 'No hay caras por revisar.'
            : `${faces.length} caras sin nombre. Clic para seleccionar, Shift+clic para un rango.`}
        </span>
        {faces.length > 0 && (
          <button className="btn" onClick={sel.all}>
            Seleccionar todas
          </button>
        )}
        <button className="btn" onClick={load} disabled={busy}>
          Recargar
        </button>
      </div>
      <TileGrid
        selected={sel.selected}
        onToggle={sel.toggle}
        tiles={faces.map((f) => ({
          id: f.id,
          uri: f.photoUri,
          face: f.faceUri && f.box ? { uri: f.faceUri, box: f.box } : undefined,
          chips: f.suggestions.map((s) => ({
            label: s.personName,
            onClick: () => patch([f.id], confirmAs(s.personName))
          }))
        }))}
      />
      <AssignBar
        count={sel.selected.size}
        names={names}
        busy={busy}
        onAssign={(name) => patch([...sel.selected], confirmAs(name))}
        onIgnore={() => patch([...sel.selected], IGNORE)}
        onClear={sel.clear}
      />
    </>
  )
}

function PeopleGrid({ people, onOpen }: { people: Person[]; onOpen: (name: string) => void }): React.JSX.Element {
  const [filter, setFilter] = useState('')
  const shown = people.filter((p) => p.name.toLowerCase().includes(filter.trim().toLowerCase()))
  return (
    <>
      <label htmlFor="people-filter" className="sr-only">
        Buscar persona
      </label>
      <input
        id="people-filter"
        className="field mb-6 max-w-xs"
        placeholder="Buscar persona"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {people.length === 0 && <p className="text-sm text-neutral-400">Todavía no has nombrado a nadie.</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-6">
        {shown.map((p) => (
          <li key={p.name}>
            <button onClick={() => onOpen(p.name)} className="group flex w-full flex-col items-center gap-2">
              <span className="aspect-square w-full overflow-hidden rounded-full bg-white/5 ring-2 ring-transparent transition group-hover:ring-violet-500">
                {p.thumbnailUri && <img src={p.thumbnailUri} alt="" loading="lazy" className="size-full object-cover" />}
              </span>
              <span className="w-full truncate text-center text-sm font-medium">{p.name}</span>
              <span className="text-xs text-neutral-500">{p.photoCount} fotos</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function PersonView({
  name,
  names,
  onBack,
  onRenamed,
  onChanged
}: {
  name: string
  names: string[]
  onBack: () => void
  onRenamed: (name: string) => void
  onChanged: () => void
}): React.JSX.Element {
  const [photos, setPhotos] = useState<PersonPhoto[] | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [matches, setMatches] = useState<FaceMatch[] | null>(null)
  const [newName, setNewName] = useState('')
  const { busy, error, run } = useBusy()
  const photoSel = useSelection(photos?.map((p) => p.id) ?? [])
  const matchSel = useSelection(matches?.map((m) => m.faceId) ?? [])

  const loadPhotos = useCallback(
    (cursor?: string) =>
      run(async () => {
        const page = await api<{ photos: PersonPhoto[]; nextToken: string | null }>(
          'GET',
          `/faces/photos?person=${q(name)}&maxKeys=200${cursor ? `&pageToken=${q(cursor)}` : ''}`
        )
        setPhotos((prev) => (cursor ? [...(prev ?? []), ...page.photos] : page.photos))
        setNext(page.nextToken)
      }),
    [name, run]
  )
  useEffect(() => {
    setMatches(null)
    loadPhotos()
  }, [loadPhotos])

  const rename = (): Promise<void> =>
    run(async () => {
      const to = newName.trim()
      if (!to || to === name) return
      await api('POST', '/faces/merge', { fromPerson: name, toPerson: to })
      setNewName('')
      onChanged()
      onRenamed(to)
    })

  const removePhotos = (): Promise<void> =>
    run(async () => {
      const ids = [...photoSel.selected]
      await inBatches(ids, (id) => api('DELETE', `/faces/by-photo/${id}?person=${q(name)}`))
      const gone = new Set(ids)
      setPhotos((p) => p?.filter((x) => !gone.has(x.id)) ?? null)
      photoSel.clear()
      onChanged()
    })

  const findMore = (): Promise<void> =>
    run(async () => setMatches(await api('GET', `/faces/find-more?person=${q(name)}`)))

  const patchMatches = (data: object): Promise<void> =>
    run(async () => {
      const ids = [...matchSel.selected]
      await inBatches(ids, (id) => api('PATCH', `/faces/${id}`, data))
      const done = new Set(ids)
      setMatches((m) => m?.filter((x) => !done.has(x.faceId)) ?? null)
      matchSel.clear()
      onChanged()
      await loadPhotos()
    })

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button className="icon" aria-label="Volver a personas" onClick={onBack}>
          ←
        </button>
        <h2 className="font-display text-2xl">{name}</h2>
        {photos && <span className="text-sm text-neutral-500">{photos.length}{next ? '+' : ''} fotos</span>}
        <form
          className="ml-auto flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            rename()
          }}
        >
          <label htmlFor="rename" className="sr-only">
            Nuevo nombre o persona con quien unir
          </label>
          <input
            id="rename"
            className="field w-56"
            list="rename-names"
            placeholder="Renombrar o unir con…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <datalist id="rename-names">
            {names
              .filter((n) => n !== name)
              .map((n) => (
                <option key={n} value={n} />
              ))}
          </datalist>
          <button className="btn" disabled={busy || !newName.trim()}>
            {names.includes(newName.trim()) ? 'Unir' : 'Renombrar'}
          </button>
        </form>
        <button className="btn-accent" onClick={findMore} disabled={busy}>
          Buscar más
        </button>
      </div>
      <ErrorLine error={error} />

      {matches && (
        <section className="mb-10">
          <div className="mb-3 flex items-center gap-3">
            <h3 className="text-sm font-semibold">¿También es {name}?</h3>
            <span className="text-sm text-neutral-500">
              {matches.length === 0 ? 'No encontré más parecidas.' : `${matches.length} parecidas`}
            </span>
            {matches.length > 0 && (
              <button className="btn" onClick={matchSel.all}>
                Seleccionar todas
              </button>
            )}
            <button className="btn" onClick={() => setMatches(null)}>
              Cerrar
            </button>
          </div>
          <TileGrid
            selected={matchSel.selected}
            onToggle={matchSel.toggle}
            tiles={matches.map((m) => ({
              id: m.faceId,
              uri: m.photoUri,
              face: m.faceUri && m.box ? { uri: m.faceUri, box: m.box } : undefined,
              caption: `parecido ${Math.round((1 - m.distance) * 100)}%`
            }))}
          />
          <AssignBar
            count={matchSel.selected.size}
            names={names}
            busy={busy}
            fixedName={name}
            onAssign={() => patchMatches(confirmAs(name))}
            onIgnore={() => patchMatches(IGNORE)}
            onClear={matchSel.clear}
          />
        </section>
      )}

      {photos && (
        <TileGrid
          selected={photoSel.selected}
          onToggle={photoSel.toggle}
          tiles={photos.map((p) => ({ id: p.id, uri: p.uri, caption: p.date }))}
        />
      )}
      {next && (
        <button className="btn mx-auto mt-6 flex" disabled={busy} onClick={() => loadPhotos(next)}>
          Cargar más
        </button>
      )}
      {photoSel.selected.size > 0 && (
        <div className="sticky bottom-4 mx-auto mt-6 flex w-fit items-center gap-3 rounded-full bg-neutral-900/95 p-2 pl-5 shadow-lg ring-1 ring-white/10 backdrop-blur">
          <span className="text-sm text-neutral-400">{photoSel.selected.size} seleccionadas</span>
          <button className="btn" disabled={busy} onClick={removePhotos}>
            No es {name}
          </button>
          <button className="icon" aria-label="Quitar selección" onClick={photoSel.clear}>
            ✕
          </button>
        </div>
      )}
    </>
  )
}

/** Face scan status. The scan itself runs in a hidden window; it starts when this shows up. */
function ScanStatus({ onShowNew }: { onShowNew: () => void }): React.JSX.Element | null {
  const [p, setP] = useState<ScanProgress | null>(null)
  /** Faces already on screen, so "Ver caras nuevas" only shows when there are more. */
  const [seen, setSeen] = useState(0)

  useEffect(() => {
    const off = window.api.onScanProgress((next) => {
      setP(next)
      if (isOffline(next.error)) setOffline(true) // the scan runs in another window, with its own api()
      if (next.done === 0) setSeen(0) // a new run counts from zero
    })
    window.api.scanControl('start')
    return off
  }, [])
  // Photos uploaded from the phone while the app is open: look again every 10 minutes, unless paused.
  const paused = p?.state === 'paused'
  useEffect(() => {
    if (paused) return
    const timer = setInterval(() => window.api.scanControl('start'), 10 * 60_000)
    return () => clearInterval(timer)
  }, [paused])

  if (!p) return null
  const counts = `${p.done} fotos, ${p.faces} caras`
  const text = {
    running:
      p.model !== undefined
        ? `Bajando el motor de caras (solo la primera vez)… ${Math.round(p.model * 100)}%`
        : `Escaneando caras… ${counts}`,
    paused: `Escaneo en pausa (${counts})`,
    idle: p.done > 0 ? `Escaneo terminado: ${counts}` : 'Caras al día: no hay fotos por escanear',
    error: isOffline(p.error) ? 'Escaneo en espera: sin conexión' : `El escaneo se detuvo: ${p.error}`
  }[p.state]
  return (
    <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg bg-white/5 px-4 py-2 text-sm text-neutral-400">
      <span className={p.state === 'error' && !isOffline(p.error) ? 'text-red-400' : undefined}>
        {text}
        {p.failed > 0 && ` · ${p.failed} no se pudieron leer`}
      </span>
      {p.faces > seen && (
        <button
          className="btn"
          onClick={() => {
            setSeen(p.faces)
            onShowNew()
          }}
        >
          Ver caras nuevas
        </button>
      )}
      {p.state === 'running' ? (
        <button className="btn ml-auto" onClick={() => window.api.scanControl('pause')}>
          Pausar
        </button>
      ) : (
        p.state !== 'idle' && (
          <button className="btn ml-auto" onClick={() => window.api.scanControl('start')}>
            {p.state === 'paused' ? 'Reanudar' : 'Reintentar'}
          </button>
        )
      )}
    </div>
  )
}

export default function Faces(): React.JSX.Element {
  const [tab, setTab] = useState<'review' | 'groups' | 'doubtful' | 'people'>('review')
  const [person, setPerson] = useState<string | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const { error, run } = useBusy()

  const loadPeople = useCallback(() => run(async () => setPeople(await api('GET', '/faces/people'))), [run])
  useEffect(() => {
    loadPeople()
  }, [loadPeople])
  const names = people.map((p) => p.name)
  /** Bumped to reload the review list (it remounts) when the scan found new faces. */
  const [reviewKey, setReviewKey] = useState(0)
  const showNewFaces = useCallback(() => {
    setReviewKey((k) => k + 1)
    loadPeople()
  }, [loadPeople])

  return (
    <div className="p-8">
      <ScanStatus onShowNew={showNewFaces} />
      <ErrorLine error={error} />
      {person ? (
        <PersonView
          name={person}
          names={names}
          onBack={() => setPerson(null)}
          onRenamed={setPerson}
          onChanged={loadPeople}
        />
      ) : (
        <>
          <div role="tablist" className="mb-6 flex gap-2">
            <button role="tab" aria-selected={tab === 'review'} className="nav-item w-auto" aria-current={tab === 'review' ? 'page' : undefined} onClick={() => setTab('review')}>
              Por revisar
            </button>
            <button role="tab" aria-selected={tab === 'groups'} className="nav-item w-auto" aria-current={tab === 'groups' ? 'page' : undefined} onClick={() => setTab('groups')}>
              ¿Quién es?
            </button>
            <button role="tab" aria-selected={tab === 'doubtful'} className="nav-item w-auto" aria-current={tab === 'doubtful' ? 'page' : undefined} onClick={() => setTab('doubtful')}>
              Nombres dudosos
            </button>
            <button role="tab" aria-selected={tab === 'people'} className="nav-item w-auto" aria-current={tab === 'people' ? 'page' : undefined} onClick={() => setTab('people')}>
              Personas ({people.length})
            </button>
          </div>
          {tab === 'review' ? (
            <Review key={reviewKey} names={names} onChanged={loadPeople} />
          ) : tab === 'groups' ? (
            <Groups names={names} onChanged={loadPeople} />
          ) : tab === 'doubtful' ? (
            <Doubtful names={names} onChanged={loadPeople} />
          ) : (
            <PeopleGrid people={people} onOpen={setPerson} />
          )}
        </>
      )}
    </div>
  )
}
