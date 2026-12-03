"""Validate the exact same VSIX in build CI and Marketplace publishing."""
import glob, json, struct, zipfile, xml.etree.ElementTree as ET
from pathlib import Path
m=json.loads(Path('vss-extension.json').read_text())
assert m.get('public') is True and m['publisher']=='pitinga' and m['id']=='pitinga-database-migration-tasks'
assert m['version']==json.loads(Path('package.json').read_text())['version']
packages=glob.glob('dist/*.vsix')
assert len(packages)==1, packages
with zipfile.ZipFile(packages[0]) as z:
    names=z.namelist()
    assert len(names)==len(set(names)), 'Duplicate VSIX entries'
    assert all(n in names for n in ['extension.vsixmanifest','extension.vsomanifest','[Content_Types].xml','LICENSE'])
    root=ET.fromstring(z.read('extension.vsixmanifest'))
    identity=next(x for x in root.iter() if x.tag.endswith('Identity'))
    assert all(identity.attrib[k]==m[v] for k,v in [('Id','id'),('Publisher','publisher'),('Version','version')])
    assets={x.attrib.get('Type'):x.attrib.get('Path') for x in root.iter() if x.tag.endswith('Asset')}
    for kind,filename in [('Icons.Default','images/extension-icon.png'),('Content.Details','overview.md'),('Content.License','LICENSE')]:
        assert assets.get('Microsoft.VisualStudio.Services.'+kind)==filename, (kind, assets)
        assert z.read(filename)==Path(filename).read_bytes(), filename
    icon=z.read('images/extension-icon.png')
    assert icon[:8]==b'\x89PNG\r\n\x1a\n' and struct.unpack('>II',icon[16:24])==(128,128)
    for c in m['contributions']:
        if c['type']!='ms.vss-distributed-task.task': continue
        name=c['properties']['name']
        task=json.loads(z.read(name+'/task.json'))
        current=json.loads(Path(name+'/task.json').read_text())
        assert task['id']==current['id'] and task['version']==current['version']
        assert task['version']['Major']==0 and list(task['execution'])==['Node24']
        assert task['minimumAgentVersion']=='4.265.1'
        for filename in ['index.cjs','runtime.cjs','icon.png']:
            assert name+'/'+filename in names
        assert z.read(name+'/icon.png')==icon, 'Task icon differs from extension icon: '+name
    assert 'FlywayOSSInstaller/integrity.cjs' in names
    assert {c['properties']['name'] for c in m['contributions']}=={'FlywayOSSInstaller','FlywayOSSExecute','FlywayOSSAudit'}
    assert len({json.loads(z.read(n+'/task.json'))['id'] for n in ['FlywayOSSInstaller','FlywayOSSExecute','FlywayOSSAudit']})==3
print('Verified Flyway VSIX identity, public source manifest, assets and Node24 tasks:',packages[0])
