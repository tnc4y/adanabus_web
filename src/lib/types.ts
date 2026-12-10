// Shapes the local API (server/) sends to the browser. Shared by both sides.

export type Direction = '0' | '1'

export type RouteDirection = {
  dir: Direction
  name: string
  firstStopId: string
  lastStopId: string
  /** Adana API id of this route+direction (used for its timetable). */
  id: string
}

export type RouteInfo = {
  code: string
  name: string
  directions: RouteDirection[]
}

export type Stop = {
  id: string
  name: string
  lat: number
  lng: number
  routes: string[]
}

export type LineStop = Stop & {
  seq: number
  /** Metres from the start of the route shape. */
  along: number
}

export type VehicleState = 'moving' | 'slow' | 'stopped' | 'atStop' | 'stale' | 'offRoute'

/**
 * Where a bus is in its working day, from the collector's point of view:
 * - service: on its way along the route
 * - terminal: standing at the first stop, waiting to leave (layover)
 * - arrived: reached the last stop, trip done
 * - jam: crawling, under ~6 km/h for minutes, away from the terminals
 * - stuck: not moving for minutes away from a stop
 * - offRoute: a little off the route shape (detour, GPS error)
 * - leaving: off the route and moving away / parked: garage, another line, out of service
 * - lost: dropped out of the live feed mid-route
 */
export type Phase = 'service' | 'terminal' | 'arrived' | 'jam' | 'stuck' | 'offRoute' | 'leaving' | 'lost'

export type Vehicle = {
  id: string
  plate: string
  route: string
  dir: Direction
  headSign: string
  lat: number
  lng: number
  /** Metres along the route shape (null when it could not be matched to it). */
  along: number | null
  /** Metres between the GPS position and the route shape. */
  offset: number | null
  /** Heading in degrees, clockwise from north. */
  heading: number
  headingSource: 'gps' | 'route' | 'motion'
  /** Smoothed speed from successive positions, km/h. Null until two fixes were seen. */
  speedKmh: number | null
  /** How many position changes the speed is based on (0 = none yet). */
  speedSamples: number
  state: VehicleState
  lastStopId: string
  nextStopId: string | null
  /** Seconds since the position last changed. */
  fixAge: number
  accessible: boolean
  ac: boolean
  bike: boolean
  phase: Phase
  /** When the current phase began, ms epoch. */
  phaseSince: number
  /** A plain-language detail about the phase ("Garaja doğru gidiyor"). */
  note: string | null
  /** Our estimate to every stop still ahead: [stop index, seconds, uncertainty in seconds]. */
  etas: [number, number, number][]
  /** This trip: when it left the first stop, the timetable slot it matches, how late. */
  trip: { departedAt: number | null; scheduled: string | null; delayMin: number | null } | null
  /** Set on a bus that dropped out of the feed: when it was last seen. */
  lostSince?: number
}

/** A bus about to leave the first stop of a line, as far as we can tell. */
export type Departure = {
  /** Expected departure, ms epoch. */
  at: number
  /** The timetable slot it covers ("23:10"), if any. */
  scheduled: string | null
  /**
   * terminal: a bus is already waiting at the first stop;
   * incoming: a bus is finishing the other direction and will turn round here;
   * schedule: only the timetable says so, no bus in sight yet.
   */
  source: 'terminal' | 'incoming' | 'schedule'
  vehicleId: string | null
  plate: string | null
  /** incoming: seconds until it reaches this terminal. */
  arrivesIn: number | null
  /** terminal: since when it has been waiting, ms epoch. */
  waitingSince: number | null
  /** Minutes after the timetable slot (0 when on time). */
  delayMin: number | null
}

export type TrafficLevel = 0 | 1 | 2 | 3

/** A stretch of a line with the traffic on it: from/to in metres along the route. */
export type TrafficPiece = { from: number; to: number; level: TrafficLevel; kmh: number }

export type LineTraffic = {
  pieces: TrafficPiece[]
  /** Overall level where there is live data (null: no bus has measured it lately). */
  level: TrafficLevel | null
  /** Extra minutes traffic adds over free-flowing streets, along the whole line. */
  delayMin: number
  /** Share of the line's length with live measurements, 0–1. */
  coverage: number
  /** The slowest stretches, by the stops around them. */
  slow: { from: string; to: string; kmh: number; level: TrafficLevel }[]
}

/** What the collector has learnt about a line so far. */
export type LineStats = {
  /** Typical end-to-end time at this hour on this kind of day. */
  tripMinutes: number | null
  tripSamples: number
  /** Typical lateness when leaving the first stop. */
  delayMinutes: number | null
  /** Typical stand at the first stop between two trips. */
  layoverMinutes: number | null
  todayTrips: number
  /** Stop-to-stop travel times measured for this line (all time). */
  observations: number
}

export type Schedule = {
  weekday: string[]
  saturday: string[]
  sunday: string[]
}

export type LineDetail = {
  route: string
  dir: Direction
  headSign: string
  stops: LineStop[]
  /** Route shape as [lng, lat] pairs. */
  shape: [number, number][]
  length: number
  vehicles: Vehicle[]
  /** Buses that dropped out of the feed mid-route in the last minutes. */
  ghosts: Vehicle[]
  /** The next buses to leave the first stop. */
  departures: Departure[]
  /** Seconds from the first stop to each stop for a bus leaving now (our travel-time model). */
  profile: number[]
  traffic: LineTraffic
  stats: LineStats
  schedule: Schedule
  updatedAt: number
}

export type Arrival = {
  vehicleId: string
  plate: string
  route: string
  dir: Direction | ''
  headSign: string
  /** Minutes until it reaches the stop, from Kentkart's own prediction. */
  minutes: number | null
  stopsAway: number | null
  lat: number
  lng: number
  accessible: boolean
  ac: boolean
  bike: boolean
  /** From our tracker, when the vehicle has been seen before. */
  speedKmh: number | null
  heading: number | null
  /** What the collector knows about this bus right now. */
  phase: Phase | null
  note: string | null
  phaseSince: number | null
}

/** A bus that will reach the stop but has not left its first stop yet. */
export type PlannedArrival = {
  route: string
  dir: Direction
  headSign: string
  /** Minutes until it reaches this stop. */
  minutes: number
  source: Departure['source']
  plate: string | null
  /** When it should leave the first stop, ms epoch. */
  departAt: number
  scheduled: string | null
}

export type StopArrivals = {
  stop: { id: string; name: string; lat: number; lng: number }
  arrivals: Arrival[]
  /** Buses still at (or on their way to) their first stop, from timetable and fleet. */
  planned: PlannedArrival[]
  routes: { code: string; name: string; dir: Direction | '' }[]
  updatedAt: number
}

export type NearbyStop = Stop & { distance: number }

/** A vehicle in the city-wide snapshot: fewer fields, many vehicles. */
export type CityVehicle = Pick<Vehicle, 'id' | 'plate' | 'route' | 'dir' | 'headSign' | 'lat' | 'lng' | 'heading' | 'speedKmh' | 'state' | 'phase'>

export type CitySnapshot = {
  vehicles: CityVehicle[]
  updatedAt: number
  /** True while the first sweep over every route is still running. */
  warming: boolean
}

// ── Journey planner ("Nasıl giderim?") ───────────────────────────────────────

export type PlanPoint = { lat: number; lng: number; name: string }

/** How likely it is to make a connection (or the first bus), and what if not. */
export type Catch = {
  /** Spare time, seconds (negative: the bus is expected before you get there). */
  slack: number
  /** Chance of making it, 0–1, from the uncertainty of both times. */
  probability: number
  verdict: 'easy' | 'likely' | 'risky' | 'unlikely'
  /** If missed: when the next bus of the same line comes, ms epoch. */
  nextAt: number | null
}

export type WalkLeg = {
  kind: 'walk'
  from: PlanPoint
  to: PlanPoint
  meters: number
  start: number
  end: number
}

export type BusLeg = {
  kind: 'bus'
  route: string
  dir: Direction
  headSign: string
  from: PlanPoint & { id: string }
  to: PlanPoint & { id: string }
  /** Expected boarding and alighting, ms epoch. */
  board: number
  alight: number
  /** Uncertainty of the boarding time, seconds. */
  sigma: number
  stops: number
  /** live: a bus already on the way; terminal/incoming/schedule: see Departure. */
  source: 'live' | Departure['source']
  vehicleId: string | null
  plate: string | null
  /** [lng, lat] pairs of the ride. */
  shape: [number, number][]
  /** Making this bus: from the walk before it, or from the previous bus. */
  catch: Catch
}

export type Itinerary = {
  start: number
  end: number
  legs: (WalkLeg | BusLeg)[]
  transfers: number
  walkMeters: number
  /** Leave no later than this to make the first bus, ms epoch. */
  leaveBy: number | null
}

export type PlanResult = {
  from: PlanPoint
  to: PlanPoint
  options: Itinerary[]
  generatedAt: number
  /** Why there are no options, when there are none. */
  note?: string
}

export type Place = { name: string; detail: string; lat: number; lng: number; kind: 'place' | 'stop' }
