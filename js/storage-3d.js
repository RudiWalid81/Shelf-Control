/* Shelf Control – interaktives 3D-Lagermodell (Three.js) */
(() => {
    "use strict";
    const rootId = "storage3DCanvasWrap";
    let renderer = null, scene = null, camera = null, frame = 0;
    let activePlace = "", foodMeshes = [], shelfTargets = [], drawerGroups = [];
    let selectedMesh = null, selectedGroup = null, pointerDown = null, dragPlane = null, raycaster = null, pointer = null;
    let animationId = 0, selectedItemId = null, currentData = null, modelMixer = null, modelRoot = null, doorOpen = false, doorActions = {};
    const THREE = window.THREE;

    function colorFor(item) {
        const value = (item.name + " " + item.category).toLocaleLowerCase("de");
        if (/pizza/.test(value)) return 0xc99a58;
        if (/milch|joghurt|käse|quark|sahne/.test(value)) return 0xe7dfc9;
        if (/obst|apfel|birne|beere|banane/.test(value)) return 0xb87962;
        if (/gemüse|tomat|karotte|spinat|salat/.test(value)) return 0x87966f;
        if (/fleisch|wurst|schinken/.test(value)) return 0xb97870;
        if (/fisch/.test(value)) return 0x8da9a3;
        if (/brot|toast/.test(value)) return 0xc49b67;
        if (/getränk|saft|wasser/.test(value)) return 0x91aaa2;
        if (/tiefkühl|gefroren/.test(value)) return 0x9bb7c5;
        return 0xb9a58b;
    }
    function material(color, roughness) {
        return new THREE.MeshStandardMaterial({ color, roughness: roughness === undefined ? 0.72 : roughness, metalness: 0.02 });
    }
    function makeLabel(text, width) {
        const canvas = document.createElement("canvas");
        canvas.width = 512; canvas.height = 128;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "rgba(255,253,248,.94)";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(5, 5, 502, 118, 22); else ctx.rect(5, 5, 502, 118);
        ctx.fill();
        ctx.strokeStyle = "#d8c9b5"; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = "#4b1d2f"; ctx.font = "600 38px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        let label = String(text || "");
        if (label.length > 23) label = label.slice(0, 21) + "…";
        ctx.fillText(label, 256, 64, 460);
        const texture = new THREE.CanvasTexture(canvas);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
        sprite.scale.set(width || 1.05, (width || 1.05) * 0.25, 1);
        return sprite;
    }
    function disposeScene() {
        if (animationId) cancelAnimationFrame(animationId);
        window.removeEventListener("resize", resize);
        if (renderer) {
            renderer.dispose();
            if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
        renderer = null; scene = null; camera = null;
        if (modelMixer) { modelMixer.stopAllAction(); modelMixer = null; }
        modelRoot = null; doorActions = {}; doorOpen = false;
        foodMeshes = []; shelfTargets = []; drawerGroups = [];
        selectedMesh = null; selectedGroup = null; selectedItemId = null;
    }
    function showSelection(item) {
        const panel = document.getElementById("storage3DSelection");
        if (!panel) return;
        if (!item) { panel.hidden = true; panel.innerHTML = ""; selectedItemId = null; return; }
        selectedItemId = item.id;
        panel.hidden = false;
        panel.innerHTML = '<strong>' + escapeText3D(item.name) + '</strong><p>' + escapeText3D(item.section) + ' · Menge ' + item.amount + '</p><div class="storage-3d-selection-actions"><button type="button" class="primary" data-storage-remove>Entnehmen</button><button type="button" data-storage-close>Schließen</button></div>';
        panel.querySelector("[data-storage-remove]").addEventListener("click", () => {
            const id = selectedItemId;
            showSelection(null);
            if (id && window.shelfStorage3DRemoveItem) window.shelfStorage3DRemoveItem(id);
        });
        panel.querySelector("[data-storage-close]").addEventListener("click", () => showSelection(null));
    }
    function escapeText3D(value) {
        return String(value || "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
    }
    function addBox(parent, w, h, d, x, y, z, mat, userData) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
        mesh.position.set(x,y,z); if(userData) mesh.userData=userData;
        mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh); return mesh;
    }
    function addCylinder(parent, rt, rb, h, x, y, z, mat, segments=24) {
        const mesh=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,segments),mat);
        mesh.position.set(x,y,z); mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh); return mesh;
    }
    function createFood(item,parent,index,total) {
        const columns=Math.min(4,Math.max(1,total));
        const x=(index%columns-(columns-1)/2)*0.66, z=0.1+Math.floor(index/columns)*0.48;
        const group=new THREE.Group(); group.position.set(x,0.22,z);
        const value=(item.name+" "+item.category).toLocaleLowerCase("de"), base=colorFor(item);
        const foodMat=material(base,0.36); let pick;
        if(/milch|saft|wasser|getränk|flasche/.test(value)){
            const isDrink=/wasser|saft|getränk/.test(value);
            pick=addCylinder(group,0.14,0.16,0.48,0,0.25,0,isDrink?material(0x9dbab3,0.2,0.05,{transparent:true,opacity:0.82}):material(0xe9e4d8,0.42),28);
            addCylinder(group,0.045,0.045,0.07,0,0.52,0,material(0x8e806f,0.28),18);
            addCylinder(group,0.15,0.15,0.10,0,0.12,0,material(isDrink?0x8ba9a4:0xe8dfce,0.38),28);
        } else if(/joghurt|quark|sahne|becher/.test(value)){
            pick=addCylinder(group,0.18,0.14,0.30,0,0.18,0,foodMat,28);
            addCylinder(group,0.185,0.185,0.035,0,0.35,0,material(0xf4eee2,0.3),28);
        } else if(/pizza/.test(value)){
            pick=addCylinder(group,0.28,0.28,0.10,0,0.12,0,material(0xb77b3f,0.55),36);
            addCylinder(group,0.245,0.245,0.025,0,0.18,0,material(0xc9a05f,0.55),36);
            for(let k=0;k<5;k++){const t=new THREE.Mesh(new THREE.SphereGeometry(0.035,12,10),material(k%2?0x9e6650:0x82905c,0.55));const q=k*1.22;t.position.set(Math.cos(q)*0.13,0.205,Math.sin(q)*0.13);group.add(t);}
        } else if(/apfel|birne|tomat|orange|zitrone|pfirsich/.test(value)){
            pick=new THREE.Mesh(new THREE.SphereGeometry(0.20,24,18),foodMat);pick.scale.set(1,0.92,0.95);pick.position.y=0.22;group.add(pick);
            addCylinder(group,0.018,0.018,0.09,0,0.43,0,material(0x6e6548),8);
        } else if(/ei/.test(value)){
            pick=new THREE.Mesh(new THREE.SphereGeometry(0.19,24,18),material(0xeee7d8,0.38));pick.scale.set(0.82,1.18,0.82);pick.position.y=0.22;group.add(pick);
        } else if(/käse/.test(value)){
            pick=addBox(group,0.40,0.24,0.34,0,0.18,0,material(0xe5c66f,0.48));
            addBox(group,0.41,0.035,0.35,0,0.31,0,material(0xf2dda0,0.42));
        } else if(/brot|toast/.test(value)){
            pick=addBox(group,0.40,0.30,0.32,0,0.18,0,material(0xb98b55,0.72));
            addBox(group,0.34,0.19,0.27,0,0.33,0,material(0xe4c99c,0.8));
        } else {
            pick=addBox(group,0.40,0.34,0.34,0,0.18,0,foodMat);
            addBox(group,0.41,0.045,0.35,0,0.36,0,material(0xe8e0d2,0.38));
        }
        pick.userData={type:"food",id:item.id,section:item.section,item}; foodMeshes.push(pick);
        const label=makeLabel(item.name,0.70);label.position.set(0,0.63,0);group.add(label);
        group.userData={type:"foodGroup",id:item.id,section:item.section};parent.add(group);return group;
    }
    function modelUrlFor(place) {
        return /gefrier|freezer|tiefkühl/i.test(String(place || "")) ? "https://cdn.3dassets.dev/assets/14038/v1/model.glb" : "https://cdn.3dassets.dev/assets/14039/v1/model.glb";
    }
    function playDoor(open) {
        if (!modelMixer) return;
        const key = Object.keys(doorActions).find(name => name.toLowerCase().includes(open ? "open" : "close"));
        if (!key) return;
        Object.values(doorActions).forEach(action => action.stop());
        const action = doorActions[key]; action.reset(); action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play(); doorOpen = open;
        const button = document.getElementById("storage3DDoorToggle"); if (button) button.textContent = open ? "Tür schließen" : "Tür öffnen";
    }
    function makeFoodMarker(item, sectionIndex, sectionCount) {
        const group = new THREE.Group();
        const y = sectionCount > 1 ? 2.12 - sectionIndex * (1.62 / (sectionCount - 1)) : 1.25;
        const siblings = currentData.items.filter(entry => entry.section === item.section);
        const index = Math.max(0, siblings.findIndex(entry => entry.id === item.id));
        group.position.set(((index % 3) - 1) * 0.22, y + 0.12 + Math.floor(index / 3) * 0.16, 0.20);
        const value = (item.name + " " + item.category).toLocaleLowerCase("de"); const color = colorFor(item); let mesh;
        if (/flasche|milch|saft|wasser|getränk/.test(value)) { mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.065,0.22,18), material(color,0.32)); mesh.position.y=0.11; }
        else if (/apfel|birne|orange|banane|beere|tomat/.test(value)) { mesh = new THREE.Mesh(new THREE.SphereGeometry(0.095,18,14), material(color,0.42)); mesh.scale.set(1,0.88,0.95); mesh.position.y=0.10; }
        else { mesh = new THREE.Mesh(new THREE.BoxGeometry(0.17,0.15,0.14), material(color,0.48)); mesh.position.y=0.08; }
        mesh.userData={type:"food",id:item.id,section:item.section,item}; mesh.castShadow=true; group.add(mesh);
        const label=makeLabel(item.name+" ×"+item.amount,0.64); label.position.set(0,0.34,0); group.add(label);
        group.userData={type:"foodGroup",id:item.id,section:item.section}; scene.add(group); foodMeshes.push(mesh);
    }
    function createModel(data) {
        disposeScene(); const wrap=document.getElementById(rootId);
        if(!wrap||!THREE){if(wrap)wrap.innerHTML="<div class=\"storage-3d-loading\">3D-Ansicht nicht verfügbar.</div>";return;}
        currentData=data; scene=new THREE.Scene(); scene.background=new THREE.Color("#f3efe8");
        camera=new THREE.PerspectiveCamera(36,1,0.1,100); camera.position.set(2.65,2.25,4.15); camera.lookAt(0,1.05,0);
        try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});}catch(error){console.error(error);wrap.innerHTML="<div class=\"storage-3d-loading\">Dein Browser unterstützt 3D nicht.</div>";return;}
        renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.7)); renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap; renderer.outputEncoding=THREE.sRGBEncoding; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.08;
        wrap.innerHTML=""; renderer.domElement.setAttribute("aria-label","Realistisches 3D-Modell von "+data.place); wrap.appendChild(renderer.domElement);
        const toggle=document.createElement("button"); toggle.type="button"; toggle.id="storage3DDoorToggle"; toggle.className="storage-3d-door-toggle"; toggle.textContent="Tür öffnen"; toggle.addEventListener("click",()=>playDoor(!doorOpen)); wrap.appendChild(toggle);
        scene.add(new THREE.HemisphereLight(0xffffff,0x77736c,1.45));
        const keyLight=new THREE.DirectionalLight(0xfff3df,2.25); keyLight.position.set(3.5,6,4); keyLight.castShadow=true; keyLight.shadow.mapSize.set(1024,1024); scene.add(keyLight);
        const fill=new THREE.DirectionalLight(0xe4edf7,0.85); fill.position.set(-4,3,-3); scene.add(fill);
        const ground=new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.MeshStandardMaterial({color:0xeeeae3,roughness:0.92})); ground.rotation.x=-Math.PI/2; ground.position.y=-0.025; ground.receiveShadow=true; scene.add(ground);
        if(!THREE.GLTFLoader){wrap.insertAdjacentHTML("beforeend","<div class=\"storage-3d-loading\">GLTFLoader fehlt.</div>");return;}
        wrap.insertAdjacentHTML("beforeend","<div class=\"storage-3d-loading storage-3d-model-loading\">Echtes 3D-Modell wird geladen …</div>");
        const loader=new THREE.GLTFLoader();
        loader.load(modelUrlFor(data.place),gltf=>{
            if(!scene||!renderer||currentData!==data)return;
            const model=gltf.scene; model.traverse(node=>{if(node.isMesh){node.castShadow=true;node.receiveShadow=true;}});
            const bounds=new THREE.Box3().setFromObject(model); const center=bounds.getCenter(new THREE.Vector3()); const height=bounds.max.y-bounds.min.y; const scale=2.55/Math.max(height,0.1);
            model.scale.setScalar(scale); model.position.set(-center.x*scale,-bounds.min.y*scale,-center.z*scale); modelRoot=model; scene.add(model);
            modelMixer=new THREE.AnimationMixer(model); doorActions={}; (gltf.animations||[]).forEach(clip=>{doorActions[clip.name]=modelMixer.clipAction(clip);}); doorOpen=false;
            if(/kühlschrank|kuhlschrank|fridge/i.test(data.place)){const closeKey=Object.keys(doorActions).find(name=>name.toLowerCase().includes("close"));if(closeKey){const action=doorActions[closeKey];action.reset();action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.play();}}
            data.sections.forEach((section,index)=>{const y=data.sections.length>1?2.12-index*(1.62/(data.sections.length-1)):1.25;const target=new THREE.Mesh(new THREE.PlaneGeometry(0.8,0.5),new THREE.MeshBasicMaterial({transparent:true,opacity:0.001,side:THREE.DoubleSide,depthWrite:false}));target.rotation.x=-Math.PI/2;target.position.set(0,y,0.22);target.userData={type:"target",section:section.label};scene.add(target);shelfTargets.push(target);});
            data.items.forEach(item=>makeFoodMarker(item,Math.max(0,data.sections.findIndex(section=>section.label===item.section)),Math.max(data.sections.length,1)));
            const loading=wrap.querySelector(".storage-3d-model-loading");if(loading)loading.remove();resize();
        },undefined,error=>{console.error("GLB konnte nicht geladen werden",error);const loading=wrap.querySelector(".storage-3d-model-loading");if(loading)loading.textContent="3D-Modell konnte nicht geladen werden. Bitte erneut versuchen.";});
        raycaster=new THREE.Raycaster();pointer=new THREE.Vector2();
        renderer.domElement.addEventListener("pointerdown",onPointerDown);renderer.domElement.addEventListener("pointermove",onPointerMove);renderer.domElement.addEventListener("pointerup",onPointerUp);renderer.domElement.addEventListener("pointercancel",onPointerUp);
        resize();window.addEventListener("resize",resize);animate();
    }    function resize() {
        if (!renderer || !camera) return;
        const wrap = document.getElementById(rootId);
        if (!wrap) return;
        const width = Math.max(320, wrap.clientWidth), height = Math.max(320, wrap.clientHeight);
        renderer.setSize(width, height, false);
        camera.aspect = width / height; camera.updateProjectionMatrix();
    }
    function animate() {
        animationId = requestAnimationFrame(animate);
        drawerGroups.forEach(drawer => {
            drawer.group.position.z += (drawer.target - drawer.group.position.z) * 0.16;
        });
        if (modelMixer) modelMixer.update(0.016);
        if (renderer && scene && camera) renderer.render(scene, camera);
    }
    function setPointer(event) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
    }
    function onPointerDown(event) {
        if (!renderer) return;
        setPointer(event);
        pointerDown = { x: event.clientX, y: event.clientY };
        const hits = raycaster.intersectObjects(foodMeshes.concat(drawerGroups.map(entry => entry.front)), false);
        if (!hits.length) return;
        const hit = hits[0].object;
        if (hit.userData.type === "drawer") {
            const drawer = drawerGroups.find(entry => entry.section === hit.userData.section);
            if (drawer) { drawer.open = !drawer.open; drawer.target = drawer.open ? 0.72 : -0.22; }
            return;
        }
        if (hit.userData.type === "food") {
            selectedMesh = hit;
            selectedGroup = hit.parent;
            renderer.domElement.setPointerCapture(event.pointerId);
            const item = currentData.items.find(entry => entry.id === hit.userData.id);
            showSelection(item || null);
        }
    }
    function onPointerMove(event) {
        if (!selectedMesh || !selectedGroup || !pointerDown || !renderer) return;
        if (Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) < 5) return;
        setPointer(event);
        const world = selectedGroup.getWorldPosition(new THREE.Vector3());
        dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -world.y);
        const point = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(dragPlane, point)) {
            selectedGroup.parent.worldToLocal(point);
            selectedGroup.position.x = point.x;
            selectedGroup.position.z = point.z;
        }
    }
    async function onPointerUp(event) {
        if (!renderer || !pointerDown) return;
        const wasDrag = selectedMesh && Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y) >= 5;
        if (wasDrag) {
            setPointer(event);
            const targets = raycaster.intersectObjects(shelfTargets, false);
            if (targets.length && selectedMesh.userData.section !== targets[0].object.userData.section) {
                const id = selectedMesh.userData.id, section = targets[0].object.userData.section;
                selectedMesh = null; selectedGroup = null; pointerDown = null;
                showSelection(null);
                const ok = await window.shelfStorage3DMoveItem(id, section);
                if (ok) { window.showToast && window.showToast("Lebensmittel verschoben"); renderActive(); }
                else renderActive();
                return;
            }
            selectedMesh = null; selectedGroup = null; pointerDown = null;
            renderActive();
            return;
        }
        selectedMesh = null; selectedGroup = null; pointerDown = null;
    }
    function renderActive() {
        if (!activePlace || !window.shelfStorage3DData) return;
        createModel(window.shelfStorage3DData(activePlace));
    }
    function setMode(mode) {
        const stage = document.getElementById("storage3DStage");
        const zones = document.getElementById("storage2DZones");
        if (!stage || !zones) return;
        window.shelfStorage3DMode = mode;
        stage.hidden = mode !== "3d";
        zones.hidden = mode === "3d";
        document.querySelectorAll("[data-storage-mode]").forEach(button => button.classList.toggle("active", button.dataset.storageMode === mode));
        if (mode === "3d") renderActive();
        else disposeScene();
    }
    function initMapControls() {
        const root = document.getElementById("storageMap");
        if (!root) return;
        const select = root.querySelector("#storage3DPlace");
        if (select) {
            activePlace = select.value;
            select.addEventListener("change", () => { activePlace = select.value; if (window.shelfStorage3DMode === "3d") renderActive(); });
        }
        root.querySelectorAll("[data-storage-mode]").forEach(button => button.addEventListener("click", () => setMode(button.dataset.storageMode)));
        setMode(window.shelfStorage3DMode || "2d");
    }
    document.addEventListener("DOMContentLoaded", () => {
        if (!THREE) console.warn("Three.js konnte nicht geladen werden.");
        document.getElementById("storageMap")?.addEventListener("shelf:storage-map-rendered", initMapControls);
        initMapControls();
        window.addEventListener("shelf:data-ready", () => { if (window.shelfStorage3DMode === "3d") renderActive(); });
        window.addEventListener("shelf:view-change", event => { if (event.detail?.view === "storage-map" && window.shelfStorage3DMode === "3d") renderActive(); });
    });
})();