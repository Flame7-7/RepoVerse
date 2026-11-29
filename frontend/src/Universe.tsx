import { OrbitControls, Stars } from '@react-three/drei'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Object3D,
  QuadraticBezierCurve3, Vector3, type InstancedMesh,
} from 'three'
import type { OrbitControls as Controls } from 'three-stdlib'
import type { Edge } from './api'
import { nodeColor, type Body, type Point } from './graph'

export interface UniverseProps {
  bodies: Body[]
  edges: Edge[]
  degrees: Map<string, number>
  selected: string | null
  focusCamera: boolean
  version: number
  reducedMotion: boolean
  onSelect: (id: string) => void
  onFallback: () => void
}

const origin: Point = [0, 0, 0]
const direction = new Vector3(0.92, 0.77, 1.2).normalize()

function Flight({ focus, radius, version, reducedMotion, onArrival, onInterrupt }: {
  focus: Point | undefined; radius: number; version: number; reducedMotion: boolean
  onArrival?: () => void; onInterrupt?: () => void
}) {
  const controls = useRef<Controls>(null)
  const { camera, invalidate, size } = useThree()
  const flying = useRef(true)
  const interrupted = useRef(false)
  const destination = useMemo(() => {
    const target = new Vector3(...(focus ?? origin))
    const zoom = focus ? 7 + radius * 2 : Math.max(23, radius * 2.15 + 5)
    const distance = zoom * Math.max(1, 0.94 / (size.width / Math.max(1, size.height)))
    return { target, view: target.clone().addScaledVector(direction, distance) }
  }, [focus, radius, size.width, size.height])
  useLayoutEffect(() => {
    flying.current = !interrupted.current
    interrupted.current = false
    invalidate()
  }, [destination, version, invalidate])

  useFrame((_, delta) => {
    const orbit = controls.current
    if (!orbit || !flying.current) return
    const tolerance = onArrival ? 0.2 : 0.005
    const near = camera.position.distanceToSquared(destination.view) < tolerance
      && orbit.target.distanceToSquared(destination.target) < tolerance
    if (near || reducedMotion) {
      camera.position.copy(destination.view)
      orbit.target.copy(destination.target)
      flying.current = false
    } else {
      const alpha = 1 - Math.exp(-5.4 * Math.min(delta, 0.08))
      camera.position.lerp(destination.view, alpha)
      orbit.target.lerp(destination.target, alpha)
    }
    orbit.update()
    if (flying.current) invalidate()
    else onArrival?.()
  }, -0.5)

  return <OrbitControls
    ref={controls} makeDefault enableDamping={!reducedMotion} dampingFactor={0.13}
    minDistance={3} maxDistance={125} onStart={() => {
      flying.current = false
      if (onInterrupt) {
        interrupted.current = true
        onInterrupt()
      }
    }}
  />
}

function Planets({ bodies, selected, degrees, onSelect, setHovered }: {
  bodies: Body[]; selected: string | null; degrees: Map<string, number>
  onSelect: (id: string) => void; setHovered: (id: string | null) => void
}) {
  const mesh = useRef<InstancedMesh>(null)
  const invalidate = useThree((state) => state.invalidate)
  const compact = useThree((state) => state.size.width < 560)
  useLayoutEffect(() => {
    if (!mesh.current) return
    const group = new Object3D()
    bodies.forEach((body, index) => {
      group.position.set(...body.position)
      group.scale.setScalar(body.radius)
      group.updateMatrix()
      mesh.current!.setMatrixAt(index, group.matrix)
      const light = Math.min(1.61, 0.98 + Math.log2((degrees.get(body.node.id) ?? 0) + 1) * 0.21)
      const picked = body.node.id === selected
      const color = new Color(nodeColor(body.node)).lerp(new Color('#ffffff'), picked ? 0.65 : 0)
      mesh.current!.setColorAt(index, color.multiplyScalar(picked ? 1.5 : light))
    })
    mesh.current.instanceMatrix.needsUpdate = true
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true
    mesh.current.computeBoundingSphere()
    invalidate()
  }, [bodies, selected, degrees, invalidate])

  function locate(event: ThreeEvent<MouseEvent | PointerEvent>) {
    event.stopPropagation()
    return event.instanceId !== undefined ? bodies[event.instanceId]?.node.id : undefined
  }

  return <instancedMesh key={bodies.length} ref={mesh} args={[undefined, undefined, bodies.length]}
    onClick={(event) => {
      const id = locate(event)
      if (id !== undefined && event.delta < 5) onSelect(id)
    }}
    onPointerMove={(event) => setHovered(locate(event) ?? null)}
    onPointerOut={() => setHovered(null)}>
    <sphereGeometry args={[1, compact ? 16 : 28, compact ? 10 : 16]} />
    <meshStandardMaterial roughness={0.56} metalness={0.12}
      emissive="#6854be" emissiveIntensity={0.15} />
  </instancedMesh>
}

function Glow({ bodies }: { bodies: Body[] }) {
  const buffers = useMemo(() => ({
    position: new Float32Array(bodies.flatMap(({ position }) => position)),
    colors: new Float32Array(bodies.flatMap(({ node }) => new Color(nodeColor(node)).toArray())),
    sizes: new Float32Array(bodies.map(({ radius, ring }) => radius * (ring ? 218 : 410))),
  }), [bodies])
  return <points frustumCulled={false} renderOrder={1} raycast={() => null}>
    <bufferGeometry>
      <bufferAttribute attach="attributes-position" args={[buffers.position, 3]} />
      <bufferAttribute attach="attributes-auraColor" args={[buffers.colors, 3]} />
      <bufferAttribute attach="attributes-auraSize" args={[buffers.sizes, 1]} />
    </bufferGeometry>
    <shaderMaterial
      transparent depthWrite={false} depthTest={false} blending={AdditiveBlending}
      vertexShader={`
        attribute vec3 auraColor;
        attribute float auraSize;
        varying vec3 color;
        void main() {
          color = auraColor;
          vec4 p = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(auraSize / max(1.0, -p.z), 3.0, 125.0);
          gl_Position = projectionMatrix * p;
        }`}
      fragmentShader={`
        varying vec3 color;
        void main() {
          float d = length(gl_PointCoord - vec2(.5));
          float a = exp(-d * 10.0) * (1.0 - smoothstep(.32, .5, d));
          gl_FragColor = vec4(color, a * .74);
        }`}
    />
  </points>
}

function segmentBuffers(bodies: Body[], edges: Edge[], selected: string | null) {
  const points = new Map(bodies.map((body) => [body.node.id, new Vector3(...body.position)]))
  const soft: number[] = []
  const bright: number[] = []
  for (const edge of edges) {
    const source = points.get(edge.source)
    const target = points.get(edge.target)
    if (!source || !target) continue
    const middle = source.clone().lerp(target, 0.5)
    middle.y += Math.min(6, source.distanceTo(target) * 0.34)
    const curve = new QuadraticBezierCurve3(source, middle, target).getPoints(16)
    const buffer = selected === edge.source || selected === edge.target ? bright : soft
    for (let index = 1; index < curve.length; index++) {
      buffer.push(...curve[index - 1].toArray(), ...curve[index].toArray())
    }
  }
  return { soft, bright }
}

function OrbitLines({ bodies, edges, selected }: Pick<UniverseProps, 'bodies' | 'edges' | 'selected'>) {
  const rings = useMemo(() => {
    const positions: number[] = []
    function ring([x, y, z]: Point, radius: number, tilt: number, resolution: number) {
      for (let step = 0; step < resolution; step++) {
        for (const fraction of [step, step + 1]) {
          const angle = fraction / resolution * Math.PI * 2
          const spread = Math.sin(angle) * radius
          positions.push(x + Math.cos(angle) * radius, y + spread * Math.sin(tilt), z + spread * Math.cos(tilt))
        }
      }
    }
    for (const radius of new Set(bodies.map((body) => body.ring).filter(Boolean))) ring(origin, radius, 0, 128)
    for (const body of bodies) {
      if (body.ring && body.node.kind === 'directory') ring(body.position, body.radius * 1.62, 0.27, 48)
    }
    return new Float32Array(positions)
  }, [bodies])
  const { soft, bright } = useMemo(() => segmentBuffers(bodies, edges, selected), [bodies, edges, selected])
  return <>
    <Segments positions={rings} opacity={0.25} color="#7868aa" />
    <Segments positions={soft} opacity={selected === null ? 0.48 : 0.14} color="#9780fb" />
    <Segments positions={bright} opacity={0.92} color="#d0b8ff" />
  </>
}

function Segments({ positions, opacity, color }: {
  positions: number[] | Float32Array; opacity: number; color: string
}) {
  const geometry = useMemo(() => {
    const shape = new BufferGeometry()
    shape.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    return shape
  }, [positions])
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return <lineSegments geometry={geometry} raycast={() => null}>
    <lineBasicMaterial color={color} transparent opacity={opacity} depthWrite={false}
      blending={AdditiveBlending} />
  </lineSegments>
}

interface LabelSurface {
  labels: Map<string, HTMLSpanElement>
  hovered: string | null
  setHovered: (id: string | null) => void
}

interface DirectoryEntry {
  entering: Body | undefined
  onEntry: (body: Body) => void
  onEntryCancel: () => void
}

function Scene(props: UniverseProps & LabelSurface & DirectoryEntry) {
  const { bodies, selected, degrees, reducedMotion, version, onSelect, onFallback } = props
  const { labels, hovered, setHovered } = props
  const { entering, onEntry, onEntryCancel } = props
  const focus = entering ?? (props.focusCamera ? bodies.find(({ node }) => node.id === selected) : undefined)
  const { gl, invalidate } = useThree()
  const projected = useMemo(() => new Vector3(), [])
  useLayoutEffect(() => {
    function fallback(event: Event) {
      event.preventDefault()
      onFallback()
    }
    const canvas = gl.domElement
    canvas.addEventListener('webglcontextlost', fallback)
    return () => canvas.removeEventListener('webglcontextlost', fallback)
  }, [gl, onFallback])
  useLayoutEffect(() => {
    gl.domElement.style.cursor = hovered !== null ? 'pointer' : 'grab'
    invalidate()
  }, [gl, hovered, invalidate])
  useFrame(({ camera, size }) => {
    for (const [index, body] of bodies.entries()) {
      const label = labels.get(body.node.id)
      if (!label) continue
      const active = body.node.id === selected || body.node.id === hovered || body === entering
      const visible = active || index === 0
        || (size.width >= 570 && index < 9 && body.node.kind === 'directory')
      const [x, y, z] = body.position
      projected.set(x, y + body.radius + 0.48, z).project(camera)
      const inside = projected.z > -1 && projected.z < 1 && Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1
      label.hidden = !visible || !inside
      if (!label.hidden) {
        label.style.left = `${(projected.x + 1) * 50}%`
        label.style.top = `${(1 - projected.y) * 50}%`
      }
    }
  })
  return <>
    <ambientLight intensity={1.18} color="#bfb1ff" />
    <directionalLight position={[3, 9, 6]} color="#e0eaff" intensity={2.3} />
    <directionalLight position={[-7, -1, -3]} color="#715cff" intensity={1.7} />
    <Stars radius={61} depth={28} count={1250} factor={1.8} saturation={0} fade speed={0} />
    <OrbitLines {...props} />
    <Planets {...{ bodies, selected, degrees, onSelect, setHovered }} />
    <Glow bodies={bodies} />
    <mesh position={[0, -0.07, 0]} rotation={[Math.PI / 2.3, 0.3, 0]}>
      <torusGeometry args={[2.33, 0.018, 8, 100]} />
      <meshBasicMaterial color="#ccb5ff" transparent opacity={0.49} />
    </mesh>
    <Flight focus={focus?.position} radius={focus?.radius ?? bodies.at(-1)?.ring ?? 0}
      version={version} reducedMotion={reducedMotion}
      onArrival={entering ? () => onEntry(entering) : undefined}
      onInterrupt={entering ? onEntryCancel : undefined} />
  </>
}

export default function Universe(props: UniverseProps) {
  const [hovered, setHovered] = useState<string | null>(null)
  const [entry, setEntry] = useState<{ scope: string; id: string; version: number } | null>(null)
  const labels = useRef(new Map<string, HTMLSpanElement>())
  const scope = props.bodies[0].node.id
  const entering = entry?.scope === scope && entry.version === props.version
    ? props.bodies.find(({ node }) => node.id === entry.id)
    : undefined

  function select(id: string) {
    const body = props.bodies.find(({ node }) => node.id === id)
    if (body?.node.kind === 'directory' && id !== scope && !props.reducedMotion) {
      setEntry({ scope, id, version: props.version })
      return
    }
    setEntry(null)
    props.onSelect(id)
  }

  return <div className="universe-canvas">
    <Canvas
      aria-label="Interactive 3D repository universe" dpr={[1, 1.65]} frameloop="demand"
      camera={{ fov: 44, near: 0.15, far: 190, position: [33, 29, 47] }}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}>
      <Scene {...props} labels={labels.current} hovered={hovered} setHovered={setHovered}
        entering={entering} onSelect={select} onEntryCancel={() => setEntry(null)}
        onEntry={(body) => {
          setEntry(null)
          props.onSelect(body.node.id)
        }} />
    </Canvas>
    <div className="celestial-labels" aria-hidden="true">
      {props.bodies.map(({ node }) => <span key={node.id} hidden
        className={`celestial-label ${node.id === props.selected || node.id === hovered || node.id === entering?.node.id ? 'active' : ''}`}
        ref={(element) => {
          if (element) labels.current.set(node.id, element)
          else labels.current.delete(node.id)
        }}>{node.name}</span>)}
    </div>
  </div>
}
