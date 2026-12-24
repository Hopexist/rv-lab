import { CachesFirst } from './CachesFirst.tsx'
import { Listing } from './Listing.tsx'
import { Sentence } from './Sentence.tsx'
import { TrainGraph } from './TrainGraph.tsx'
import './design.css'

/** Mockups to choose from. They are removed once a direction is chosen. */
export const DESIGNS = { a: Listing, b: TrainGraph, c: Sentence, caches: CachesFirst }
