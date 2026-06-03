function textExporter(thisObj) {
    var myComp;
    var myFile;
    var xmlLines = []; // Collect all XML into an array, write once
    var myProj = app.project.file;

    if (myProj != null) {
        myProj = File.decode(myProj.fsName);
        var parts = myProj.split(/[\/\\]/);
        myProj = parts[parts.length - 1];
    } else {
        myProj = "untitled";
    }

    var nullName = (myProj !== "untitled" && myProj !== "null")
        ? myProj.slice(0, myProj.length - 4) + ".xml"
        : "untitled.xml";

    var saveDlg = "Save *.xml file";
    var openDlg = "Open *.xml file";
    var defaultName = "~/Desktop/" + nullName;
    var extension = "eXtensible Markup Language file:*.xml";

    var processedComps = {};

    var myPalette = UI(thisObj);
    if (myPalette != null && myPalette instanceof Window) {
        myPalette.show();
    }

    function UI(thisObj) {
        var main = (thisObj instanceof Panel) ? thisObj : new Window("palette", "textExporter", undefined, { resizeable: true });
        if (main != null) {
            main.preferredSize = [220, ""];
            main.margins = 15;

            var pal = main.add("group");
            pal.preferredSize = [220, ""];
            pal.orientation = "column";

            var textGroup = pal.add("panel", undefined, "Export text layers");
            textGroup.alignment = "fill";
            textGroup.alignChildren = ["left", "bottom"];
            textGroup.add("statictext", undefined, 'Select a Folder or Composition\nfrom the "Project" panel', { multiline: true });

            var exportButton = textGroup.add("button", undefined, "Export text");
            exportButton.helpTip = "Exports all text layers as a .xml file.";

            var importButton = textGroup.add("button", undefined, "Import text");
            importButton.helpTip = "Imports text from a .xml file.";

            exportButton.onClick = function () {
                myComp = app.project.activeItem;
                if (myComp != null && (myComp instanceof FolderItem || myComp instanceof CompItem)) {
                    exportAsXML();
                } else {
                    alert("Please select a Folder or Composition in the Project panel.");
                }
            };

            importButton.onClick = function () {
                myComp = app.project.activeItem;
                if (myComp != null && (myComp instanceof FolderItem || myComp instanceof CompItem)) {
                    importXML();
                } else {
                    alert("Please select a Folder or Composition in the Project panel.");
                }
            };

            main.layout.layout(true);
            main.layout.resize();
            main.onResizing = main.onResize = function () { this.layout.resize(); };
        }
        return main;
    }

    // ── EXPORT ──────────────────────────────────────────────────

    function exportAsXML() {
        var xmlFile = new File(defaultName);
        myFile = xmlFile.saveDlg(saveDlg, extension);
        if (myFile == null) return;

        processedComps = {};
        xmlLines = [];

        var projectName = (myProj !== "untitled" && myProj !== "null")
            ? myProj.slice(0, myProj.length - 4)
            : "untitled";

        xmlLines.push('<?xml version="1.0" encoding="UTF-8"?>');
        xmlLines.push('<project name="' + escapeXML(projectName) + '">');

        if (myComp instanceof FolderItem) {
            collectFromFolder(myComp);
        } else if (myComp instanceof CompItem) {
            collectFromComp(myComp);
        }

        xmlLines.push('</project>');

        // Write everything in one line
        var fullXML = xmlLines.join("\n");

        try {
            myFile.encoding = "UTF-8";
            var opened = myFile.open("w");
            if (!opened) {
                alert("Cannot open file for writing:\n" + myFile.fsName);
                return;
            }
            myFile.write(fullXML);
            myFile.close();
            alert("Export complete!\nLines written: " + xmlLines.length + "\nFile: " + myFile.fsName);
        } catch (e) {
            alert("Write error: " + e.message);
        }
    }

    function collectFromFolder(folder) {
        for (var i = 1; i <= folder.numItems; i++) {
            var item = folder.item(i);
            if (item instanceof FolderItem) {
                collectFromFolder(item);
            } else if (item instanceof CompItem) {
                collectFromComp(item);
            }
        }
    }

    function collectFromComp(comp) {
        if (processedComps[comp.id]) return;
        processedComps[comp.id] = true;

        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (!layer.enabled) continue;

            // First check nested comp
            try {
                if (layer.source instanceof CompItem) {
                    collectFromComp(layer.source);
                    continue;
                }
            } catch (e) { /* layer without source */ }

            // Check if it's a text layer
            if (layer instanceof TextLayer) {
                try {
                    var rawText = layer.sourceText.value.text;
                    // Remove control characters but keep \n (\x0A) and \r (\x0D)
                    var cleanText = rawText.replace(/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, " ");

                    // CDATA allows writing & ' " < > without escaping — XML parser will return original text on import
                    var safeText = cleanText.replace(/\]\]>/g, "]]]]><![CDATA[>"); // only character that breaks CDATA
                    xmlLines.push(
                        '<composition name="' + escapeXML(comp.name) + '">' +
                        '<layer name="' + escapeXML(layer.name) + '">' +
                        '<![CDATA[' + safeText + ']]>' +
                        '</layer>' +
                        '</composition>'
                    );
                } catch (e) {
                    xmlLines.push('<!-- ERROR reading layer "' + layer.name + '": ' + e.message + ' -->');
                }
            }
        }
    }

    // ── IMPORT ──────────────────────────────────────────────────

    function importXML() {
        var tempFile = new File(defaultName);
        myFile = tempFile.openDlg(openDlg, extension);
        if (myFile == null) return;

        myFile.encoding = "UTF-8";
        myFile.open("r");
        var xmlString = myFile.read();
        myFile.close();

        if (!xmlString || xmlString.length === 0) {
            alert("File is empty.");
            return;
        }

        var xmlProject;
        try {
            xmlProject = new XML(xmlString);
        } catch (e) {
            alert("Error parsing XML:\n" + e.message);
            return;
        }

        xmlProject.normalize();
        processedComps = {};
        var count = 0;

        if (myComp instanceof FolderItem) {
            count = importFromFolder(myComp, xmlProject);
        } else if (myComp instanceof CompItem) {
            count = importFromComp(myComp, xmlProject);
        }

        alert("Import complete! Updated " + count + " text layers.");
    }

    function importFromFolder(folder, xmlProject) {
        var count = 0;
        for (var i = 1; i <= folder.numItems; i++) {
            var item = folder.item(i);
            if (item instanceof FolderItem) {
                count += importFromFolder(item, xmlProject);
            } else if (item instanceof CompItem) {
                count += importFromComp(item, xmlProject);
            }
        }
        return count;
    }

    function importFromComp(comp, xmlProject) {
        if (processedComps[comp.id]) return 0;
        processedComps[comp.id] = true;
        var count = 0;

        for (var i = 1; i <= comp.numLayers; i++) {
            var layer = comp.layer(i);
            if (!layer.enabled) continue;

            try {
                if (layer.source instanceof CompItem) {
                    count += importFromComp(layer.source, xmlProject);
                    continue;
                }
            } catch (e) { /* layer without source */ }

            if (layer instanceof TextLayer) {
                var compositions = xmlProject.elements();
                for (var j = 0; j < compositions.length(); j++) {
                    var compNode = compositions[j];
                    if (
                        String(compNode.@name) === comp.name &&
                        String(compNode.layer.@name) === layer.name
                    ) {
                        try {
                            app.beginUndoGroup("Import text: " + layer.name);
                            layer.sourceText.setValue(String(compNode.layer));
                            app.endUndoGroup();
                            count++;
                        } catch (e) {
                            app.endUndoGroup();
                        }
                        break;
                    }
                }
            }
        }
        return count;
    }

    // ── UTILITIES ─────────────────────────────────────────────────

    function escapeXML(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&apos;");
    }
}

textExporter(this);