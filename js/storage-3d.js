/* Shelf Control – interaktives 3D-Lagermodell (Three.js) */
(() => {
    "use strict";
    const rootId = "storage3DCanvasWrap";
    let renderer = null, scene = null, camera = null, frame = 0;
    let activePlace = "", foodMeshes = [], shelfTargets = [], drawerGroups = [];
    let selectedMesh = null, selectedGroup = null, pointerDown = null, dragPlane = null, raycaster = null, pointer = null;
    let animationId = 0, selectedItemId = null, currentData = null;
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
    function createModel(data) {
        disposeScene();
        const wrap = document.getElementById(rootId);
        if (!wrap || !THREE) {
            if (wrap) wrap.innerHTML = '<div class="storage-3d-loading">Die 3D-Ansicht konnte nicht geladen werden.</div>';
            return;
        }
        currentData = data;
        scene = new THREE.Scene();
        scene.background = new THREE.Color("#f3efe8");
        camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
        camera.position.set(6.1, 3.8, 8.2);
        camera.lookAt(0, 0, 0);
        try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); }
        catch (error) { console.error("3D-Ansicht nicht verfügbar:", error); wrap.innerHTML = '<div class="storage-3d-loading">Dein Browser unterstützt die 3D-Ansicht gerade nicht.</div>'; return; }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8));
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.12;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.domElement.setAttribute("aria-label", "Interaktives 3D-Modell von " + data.place);
        wrap.innerHTML = "";
        wrap.appendChild(renderer.domElement);

        scene.add(new THREE.HemisphereLight(0xffffff,0x8b8175,1.25));
        const keyLight=new THREE.DirectionalLight(0xfff4e5,2.8); keyLight.position.set(4,8,6); keyLight.castShadow=true; keyLight.shadow.mapSize.set(1024,1024); scene.add(keyLight);
        const fill=new THREE.DirectionalLight(0xe2ebf5,1.0); fill.position.set(-5,3,-4); scene.add(fill);
        const frontLight=new THREE.PointLight(0xffffff,0.7,14); frontLight.position.set(0,1.5,5); scene.add(frontLight);

        const cabinet = new THREE.Group(); scene.add(cabinet);
        const shell=material(0xf0eee9,0.30,0.12), liner=material(0xdfe2df,0.42,0.06);
        const gasket=material(0x777b79,0.82), steel=material(0x9da5a5,0.24,0.72);
        addBox(cabinet,3.88,4.42,0.20,0,0,-1.05,liner);
        addBox(cabinet,0.22,4.48,2.22,-1.86,0,0,shell);
        addBox(cabinet,0.22,4.48,2.22,1.86,0,0,shell);
        addBox(cabinet,3.98,0.22,2.22,0,2.16,0,shell);
        addBox(cabinet,3.98,0.22,2.22,0,-2.16,0,shell);
        addBox(cabinet,3.55,4.05,0.035,0,0,-0.925,material(0xe9ece9,0.65));
        addBox(cabinet,0.055,4.08,0.07,-1.76,0,1.03,gasket);
        addBox(cabinet,0.055,4.08,0.07,1.76,0,1.03,gasket);
        addBox(cabinet,3.55,0.055,0.07,0,2.00,1.03,gasket);
        addBox(cabinet,3.55,0.055,0.07,0,-2.00,1.03,gasket);
        addBox(cabinet,3.58,0.045,0.08,0,1.94,1.04,steel);
        addBox(cabinet,3.58,0.045,0.08,0,-1.94,1.04,steel);

        const sections = data.sections.length ? data.sections : [{ label: "Innenraum", type: "shelf" }];
        const spacing = sections.length > 1 ? 3.55 / (sections.length - 1) : 0;
        sections.forEach((section, index) => {
            const y = sections.length > 1 ? 1.7 - index * spacing : 0;
            const drawer = /drawer|basket/i.test(section.type || "");
            const holder = new THREE.Group();
            holder.position.set(0, y, 0);
            cabinet.add(holder);
            if (drawer) {
                const drawerGroup = new THREE.Group();
                drawerGroup.position.z = -0.22;
                holder.add(drawerGroup);
                const drawerFloor = addBox(drawerGroup,2.95,0.12,1.72,0,-0.12,0.02,material(0xd7e0df,0.22,0.05,{transparent:true,opacity:0.82}),{type:"target",section:section.label});
                shelfTargets.push(drawerFloor);
                const clearPlastic=material(0xcbd8d7,0.18,0.02,{transparent:true,opacity:0.48});
                addBox(drawerGroup,0.075,0.36,1.72,-1.43,0.02,0.02,clearPlastic);
                addBox(drawerGroup,0.075,0.36,1.72,1.43,0.02,0.02,clearPlastic);
                addBox(drawerGroup,2.95,0.36,0.075,0,0.02,-0.80,clearPlastic);
                const front=addBox(drawerGroup,3.0,0.40,0.09,0,0.02,0.90,material(0xdce5e2,0.22,0.05,{transparent:true,opacity:0.62}),{type:"drawer",section:section.label});
                addBox(drawerGroup,0.72,0.045,0.045,0,0.02,0.97,steel);
                drawerGroups.push({ group: drawerGroup, open: false, target: -0.22, front, section: section.label });
                const content = new THREE.Group(); content.position.set(0, 0.04, 0.02); drawerGroup.add(content);
                const list = data.items.filter(item => item.section === section.label);
                list.forEach((item, itemIndex) => createFood(item, content, itemIndex, list.length));
            } else {
                const shelf = addBox(holder,3.10,0.10,1.86,0,-0.08,0,material(0xdce4e2,0.2,0.08,{transparent:true,opacity:0.78}),{type:"target",section:section.label});
                addBox(holder,3.12,0.035,0.055,0,-0.02,0.91,steel);
                shelfTargets.push(shelf);
                const label = makeLabel(section.label, 1.25); label.position.set(-1.22, 0.10, 0.99); holder.add(label);
                const content = new THREE.Group(); content.position.set(0, 0.02, 0.03); holder.add(content);
                const list = data.items.filter(item => item.section === section.label);
                list.forEach((item, itemIndex) => createFood(item, content, itemIndex, list.length));
            }
        });
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), material(0xeeeae3,0.88));
        floor.rotation.x = -Math.PI / 2; floor.position.y = -2.28; floor.receiveShadow = true; scene.add(floor);
        const title = makeLabel(data.place, 2.2); title.position.set(0, 2.55, 0); scene.add(title);

        raycaster = new THREE.Raycaster(); pointer = new THREE.Vector2();
        renderer.domElement.addEventListener("pointerdown", onPointerDown);
        renderer.domElement.addEventListener("pointermove", onPointerMove);
        renderer.domElement.addEventListener("pointerup", onPointerUp);
        renderer.domElement.addEventListener("pointercancel", onPointerUp);
        resize();
        window.addEventListener("resize", resize);
        animate();
    }
    function resize() {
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