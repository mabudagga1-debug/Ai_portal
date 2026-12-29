import {radarTick} from '../server/radar-background.mjs';
export function POST(request){return radarTick(request)}
export function GET(request){return radarTick(request)}
