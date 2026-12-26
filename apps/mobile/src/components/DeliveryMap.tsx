import {useEffect,useState} from "react";
import {Image,Linking,Pressable,Text,View} from "react-native";
import {deliveryViewport,type LatLng} from "@omino/shared";
import * as Location from "expo-location";
import {api} from "@/lib/api";

export function SharePosition({id}:{id:string}){
  const [on,setOn]=useState(false);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    if(!on)return;
    let active=true;
    let pending=Promise.resolve();
    let timer:ReturnType<typeof setTimeout>|undefined;
    async function send(){
      try{
        if(!(await Location.requestForegroundPermissionsAsync()).granted)throw Error("Allow GPS access to share.");
        const {coords}=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
        if(!active)return;
        pending=api.sharePosition(id,{lat:coords.latitude,lng:coords.longitude}).then(()=>{});
        await pending;
        if(active){setMessage("Sharing with your rider while this screen is open.");timer=setTimeout(send,15000)}
      }catch(e){if(active){setMessage(e instanceof Error?e.message:"Sharing unavailable");setOn(false)}}
    }
    void send();
    return ()=>{active=false;clearTimeout(timer);void pending.catch(()=>{}).then(()=>api.sharePosition(id,null)).catch(()=>{})};
  },[on,id]);
  return <Pressable style={{paddingVertical:12}} onPress={()=>{setMessage("");setOn(!on)}}>
    <Text style={{fontWeight:"700",color:"#00613e"}}>{on?"Stop sharing":"Share my live GPS with rider"}</Text>
    <Text>{message||"Optional · Within 250 m of your delivery pin"}</Text>
  </Pressable>
}

export function DeliveryMap({start,end}:{start:LatLng;end?:LatLng|null}){
  const [width,setWidth]=useState(0);
  const [zoom,setZoom]=useState(0);
  const [follow,setFollow]=useState(false);
  const [points,setPoints]=useState<LatLng[]>([]);
  const [steps,setSteps]=useState("");
  const view=deliveryViewport(start,end??undefined,width,240,zoom,follow);
  async function route(){
    if(!end)return;
    try{
      setSteps("Finding road route…");
      const res=await fetch(`https://router.project-osrm.org/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=simplified&geometries=geojson&steps=true`);
      const road=(await res.json()).routes[0];
      setPoints(road.geometry.coordinates.map(([lng,lat]:number[])=>({lat,lng})));
      setSteps(road.legs[0].steps.map((s:{maneuver:{type:string;modifier?:string};name:string;distance:number})=>[s.maneuver.type,s.maneuver.modifier,s.name,Math.round(s.distance)+" m"].filter(Boolean).join(" ")).join("\n"));
    }catch{setPoints([]);setSteps("Route unavailable. Try again or use the address.")}
  }
  return <View>
    <View style={{height:240,overflow:"hidden",borderRadius:12}} onLayout={e=>setWidth(e.nativeEvent.layout.width)}>
      {width>0&&view.tiles.map(t=><Image key={t.key} source={{uri:t.url}} style={{position:"absolute",left:t.left,top:t.top,width:256,height:256}}/>)}
      {points.slice(1).map((point,i)=>{
        const a=view.pixel(points[i]!),b=view.pixel(point);
        const w=Math.hypot(a.left-b.left,a.top-b.top);
        return <View key={i} style={{position:"absolute",height:4,width:w+2,backgroundColor:"#1468cc",left:(a.left+b.left-w)/2-1,top:(a.top+b.top)/2-2,transform:[{rotate:Math.atan2(b.top-a.top,b.left-a.left)+"rad"}]}}/>;
      })}
      <Text style={{position:"absolute",...view.rider,marginLeft:-16,marginTop:-16,fontSize:22,backgroundColor:"white",borderRadius:16}}>🛵</Text>
      {view.customer&&<Text style={{position:"absolute",...view.customer,marginLeft:-16,marginTop:-16,fontSize:22,backgroundColor:"white",borderRadius:16}}>👤</Text>}
      <Text style={{position:"absolute",bottom:0,right:0,fontSize:11,backgroundColor:"white"}} onPress={()=>void Linking.openURL("https://www.openstreetmap.org/copyright")}>© OpenStreetMap contributors</Text>
    </View>
    <View style={{flexDirection:"row",justifyContent:"space-around",paddingVertical:12}}>
      <Text onPress={()=>setZoom(z=>Math.max(-10,z-1))}>Zoom −</Text><Text onPress={()=>setZoom(z=>Math.min(10,z+1))}>Zoom +</Text>
      <Text onPress={()=>{setZoom(0);setFollow(false)}}>Fit</Text><Text onPress={()=>{setZoom(0);setFollow(true)}}>Follow rider</Text>
    </View>
    {end&&<Pressable onPress={route}><Text style={{fontWeight:"700",color:"#00613e"}}>{points.length?"Refresh":"Show"} directions · Share GPS points with OSRM</Text><Text>{steps}</Text></Pressable>}
  </View>
}
