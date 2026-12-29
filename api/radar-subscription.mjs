import {radarSubscription} from '../server/radar-background.mjs';
export function GET(request){return radarSubscription(request)}
export function POST(request){return radarSubscription(request)}
