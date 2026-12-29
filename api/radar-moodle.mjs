import {handleMoodle} from '../server/radar-moodle.mjs';
export async function GET(request){return handleMoodle(request)}
export async function POST(request){return handleMoodle(request)}
