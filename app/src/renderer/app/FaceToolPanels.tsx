import type { FaceOperation, FittedStyle, HoleSettings, JointNote, ModelResult, RoundNote, TextSettings, Vec3 } from '@/shared/engine-protocol'
import type { Placing } from './JointPositions'
import type { Spots } from './jointSpots'
import { FittedPartPanel } from './FittedPartPanel'
import { HolePanel, ThreadPanel, type RoundPlace } from './HolePanel'
import { OffsetPlanePanel, ResizePanel, ShellPanel, VentPanel } from './OffsetPlanePanel'
import { TextPanel } from './TextPanel'
import { TexturePanel } from './TexturePanel'

/** The panel of the open face tool, new or a saved step History is editing. */
export function FaceToolPanels({ tool, editing, busy, model, selected, holePosition, body, preset, saved, holeInitial, holeSpots,
  holeNote, placing, onHoleSpots, holeRound, holePlace, onHolePlace, onCylinder, holeTicked, onHoleTicked, textureFaces, text, onText, textOver,
  fitting, onChange, onCancel, onPreview, onApply }: {
  tool: FaceOperation['faceOperation']
  /** The saved step being edited, and its settings. */
  editing?: string
  preset?: Record<string, string>
  saved: boolean
  busy: boolean
  model?: ModelResult
  /** The clicked face, where it was clicked, and its body. */
  selected?: number
  holePosition?: Vec3
  body?: number
  holeInitial?: Partial<HoleSettings>
  /** The holes' places as moved, the preview's rating of them, and moving them. */
  holeSpots?: Spots
  holeNote?: JointNote
  placing?: Placing
  onHoleSpots: (spots: Spots | undefined) => void
  /** The same for a hole in a round side. */
  holeRound?: RoundNote
  holePlace?: RoundPlace
  onHolePlace: (place: RoundPlace) => void
  /** The clicked curved face is a cylinder. */
  onCylinder: boolean
  /** The holes ticked to be worked on together. */
  holeTicked: number[]
  onHoleTicked: (ticked: number[]) => void
  /** The chosen face's part's other faces, which a texture can go on in the same step. */
  textureFaces?: { index: number; label: string }[]
  /** Text's settings, which its handles on the model change too, and whether some of it is off the face. */
  text: TextSettings
  onText: (settings: TextSettings) => void
  textOver: boolean
  /** A lid, cap, base or plug: what fits the chosen face, the one asked for, this printer's fits, and the look apart. */
  fitting: { offered?: FittedStyle[]; opened?: FittedStyle; fits?: Record<string, number>; measured?: boolean; apart: boolean }
  onChange: () => void
  onCancel: () => void
  onPreview: (operation: FaceOperation) => void
  onApply: (operation: FaceOperation) => void
}) {
  return <>
    {tool === 'text' && <TextPanel key={editing ?? 'new'} busy={busy} at={String(selected)} settings={text} onSettings={onText} over={textOver}
      planar={saved || (selected !== undefined && !!model?.shape.faces[selected]?.planar)}
      onCancel={onCancel}
      onPreview={(settings) => onPreview({ faceOperation: 'text', settings })}
      onApply={(settings) => onApply({ faceOperation: 'text', settings })} />}
    {tool === 'fitted_part' && <FittedPartPanel key={editing ?? 'new'} busy={busy} picked={saved || selected !== undefined} at={String(selected)}
      preset={preset} {...fitting} onChange={onChange} onCancel={onCancel}
      onPreview={(settings) => onPreview({ faceOperation: 'fitted_part', settings })}
      onApply={(settings) => onApply({ faceOperation: 'fitted_part', settings })} />}
    {tool === 'vent_cut' && <VentPanel key={editing ?? 'new'} busy={busy}
      planar={saved || (selected !== undefined && !!model?.shape.faces[selected]?.planar)}
      preset={preset} onChange={onChange} onCancel={onCancel}
      at={String(selected)} onPreview={(settings) => onPreview({ faceOperation: 'vent_cut', settings })}
      onApply={(settings) => onApply({ faceOperation: 'vent_cut', settings })} />}
    {tool === 'resize_round' && <ResizePanel key={editing ?? 'new'} busy={busy}
      planar={saved || selected !== undefined}
      preset={preset} onChange={onChange} onCancel={onCancel}
      at={String(selected)} onPreview={(settings) => onPreview({ faceOperation: 'resize_round', settings })}
      onApply={(settings) => onApply({ faceOperation: 'resize_round', settings })} />}
    {tool === 'shell' && <ShellPanel key={editing ?? 'new'} busy={busy}
      planar={saved || selected !== undefined}
      preset={preset} onChange={onChange} onCancel={onCancel}
      at={String(selected)} onPreview={(settings) => onPreview({ faceOperation: 'shell', settings })}
      onApply={(settings) => onApply({ faceOperation: 'shell', settings })} />}
    {tool === 'offset_plane' && <OffsetPlanePanel key={editing ?? 'new'} busy={busy}
      planar={saved || (selected !== undefined && !!model?.shape.faces[selected]?.planar)}
      preset={preset} onChange={onChange} onCancel={onCancel}
      at={String(selected)} onPreview={(settings) => onPreview({ faceOperation: 'offset_plane', settings })}
      onApply={(settings) => onApply({ faceOperation: 'offset_plane', settings })} />}
    {tool === 'face_texture' && <TexturePanel key={editing ?? 'new'} busy={busy} at={String(selected)} preset={preset}
      selected={saved || selected !== undefined}
      others={saved ? undefined : textureFaces}
      onChange={onChange} onCancel={onCancel}
      onPreview={(settings, also) => onPreview({ faceOperation: 'face_texture', settings, also })}
      onApply={(settings, also) => onApply({ faceOperation: 'face_texture', settings, also })} />}
    {model && tool === 'hole' && <HolePanel key={editing ?? 'new'} busy={busy} at={JSON.stringify([selected, holePosition])}
      bodies={model.bodies} body={body} preset={preset} initial={holeInitial} spots={holeSpots} note={holeNote} placing={placing} onSpots={onHoleSpots}
      selected={saved || (selected !== undefined && (!!model.shape.faces[selected]?.planar || onCylinder))}
      curved={saved ? preset?.around !== undefined || preset?.along !== undefined : onCylinder}
      round={holeRound} place={holePlace} onPlace={onHolePlace} ticked={holeTicked} onTicked={onHoleTicked}
      onChange={onChange} onCancel={onCancel}
      onPreview={(settings, untilBody) => onPreview({ faceOperation: 'hole', settings, untilBody, position: holePosition })}
      onApply={(settings, untilBody) => onApply({ faceOperation: 'hole', settings, untilBody, position: holePosition })} />}
    {model && tool === 'thread' && <ThreadPanel key={editing ?? 'new'} busy={busy} at={String(selected)}
      preset={preset}
      selected={saved || (selected !== undefined && !model.shape.faces[selected]?.planar)}
      onChange={onChange} onCancel={onCancel}
      onPreview={(settings) => onPreview({ faceOperation: 'thread', settings })}
      onApply={(settings) => onApply({ faceOperation: 'thread', settings })} />}
  </>
}
