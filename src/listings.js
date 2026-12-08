import express from 'express';
import {q} from './db.js';
import {role} from './access.js';
import {text,num,integer,money,fail} from './validation.js';
import {geocode,distance} from './maps.js';
export function createListings({query:q, geocodeAddress:geocode, campusDistance:distance}) {
const listings=express.Router();
listings.get('/',async(req,res)=>{const s=String(req.query.search||'').slice(0,100),a=String(req.query.amenity||'').slice(0,100),max=req.query.max?money(req.query.max):99999999;
 res.json(await q('SELECT * FROM listings WHERE archived=0 AND (name LIKE ? OR address LIKE ?) AND amenities LIKE ? AND price<=? ORDER BY id DESC LIMIT 200',[`%${s}%`,`%${s}%`,`%${a}%`,max]));});
listings.get('/mine',role('landlord'),async(req,res)=>res.json(await q('SELECT * FROM listings WHERE landlord_id=? AND archived=0',[req.user.id])));
listings.get('/geocode',role('landlord'),async(req,res)=>res.json(await geocode(req.query.address)));
async function get(id){const [r]=await q('SELECT * FROM listings WHERE id=? AND archived=0',[integer(id)]);if(!r)fail('Listing not found',404);return r;}
listings.get('/:id',async(req,res)=>res.json(await get(req.params.id)));
listings.get('/:id/distance',async(req,res)=>{const r=await get(req.params.id);res.json(await distance(r.lat,r.lon));});
function values(b){
 if(!b||typeof b!=='object')fail('Listing details required');
 const lat=b.lat===''||b.lat==null?null:num(b.lat,-90,90);
 const lon=b.lon===''||b.lon==null?null:num(b.lon,-180,180);
 if((lat===null)!==(lon===null))fail('Provide both latitude and longitude');
 return [text(b.name,120),text(b.address),money(b.price),text(b.amenities,500),text(b.description,4000),integer(b.available,0,10000),lat,lon];
}
listings.post('/',role('landlord'),async(req,res)=>{const r=await q('INSERT INTO listings(name,address,price,amenities,description,available,lat,lon,landlord_id) VALUES(?,?,?,?,?,?,?,?,?)',[...values(req.body),req.user.id]);res.status(201).json({id:r.insertId});});
listings.put('/:id',role('landlord'),async(req,res)=>{const r=await get(req.params.id);if(r.landlord_id!==req.user.id)fail('Access denied',403);await q('UPDATE listings SET name=?,address=?,price=?,amenities=?,description=?,available=?,lat=?,lon=? WHERE id=? AND landlord_id=?',[...values(req.body),r.id,req.user.id]);res.json({id:r.id});});
listings.delete('/:id',role('landlord'),async(req,res)=>{const r=await get(req.params.id);if(r.landlord_id!==req.user.id)fail('Access denied',403);await q('UPDATE listings SET archived=1 WHERE id=? AND landlord_id=?',[r.id,req.user.id]);res.status(204).end();});
return listings;
}
export const listings=createListings({query:q,geocodeAddress:geocode,campusDistance:distance});
