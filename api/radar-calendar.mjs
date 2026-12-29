import {handleRadarCalendar} from '../server/radar-calendar.mjs';
export async function POST(request){return await handleRadarCalendar(request,process.env)??new Response(null,{status:405})}
