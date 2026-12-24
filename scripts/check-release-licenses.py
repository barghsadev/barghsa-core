#!/usr/bin/env python3
"""Check the license policy against exact runtime images and browser output."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import subprocess
import sys
import tarfile
from urllib.parse import quote


ALLOWED = frozenset({'MIT', 'Apache-2.0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause'})
IMAGE_SCOPES = ('app', 'web', 'clamav', 'postgres', 'postgres-staging')
OBJECTSTORE_SCOPE = 'objectstore'
STAGING_SCOPES = {
    'initialized': ('app', 'web'),
    'bootstrap': ('postgres-staging', 'clamav', 'app', 'web'),
}
RETAINED_SCOPES = ('postgres-staging', 'clamav')
FIRST_PARTY = {
    'pkg:npm/%40barghsa/' + package + '@0.0.0'
    for package in ('api', 'db', 'i18n', 'shared', 'telemetry', 'ui', 'web', 'worker')
}
FONT_FILES = {
    '84a382e46c30fb4f73d0e3800c16d0af15888e2731e57fa5f93e2c29a2c6a957': 'vazirmatn@5.3.0',
    'd29c041cd4294af893cf3c01dfab6d47202c667ab55d702f68782599918c651d': 'vazirmatn@5.3.0',
    '3100e775e8616cd2611beecfa23a4263d7037586789b43f035236a2e6fbd4c62': 'inter@5.3.0',
}
NOTICES = {
    'Vazirmatn-OFL.txt': 'e6f4ce7b6c830d5a25a4f8ac777c267cd7d3c180bc2a7150ca57cbb9b280c4b7',
    'Inter-OFL.txt': '3b0a5fca3d17942cde889069889dedbbbd075e9b599968c82a95f4d944e9b345',
    'DOMPurify-Apache-2.0.txt': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
}
FONT_EXTENSIONS = {'.woff', '.woff2', '.ttf', '.otf', '.eot', '.ttc'}
APP_MIT_NOTICES = {
    'pkg:npm/busboy@1.6.0': 'd06b5d27bbbbe22c36b1fd88406b1208876e2d37d795f5b8eaed951a459a3111',
    'pkg:npm/png-js@2.0.0': 'bdb26a2ec815931ed6a38f3416362566204ee85ecdef96702b636402da4c75c3',
    'pkg:npm/streamsearch@1.1.0': '7c28463b739e2e73a49bf127d0bda427f8c55f0b37365a044c3c3f254716118b',
}
POSTGRES_GO_LICENSES = {
    'pkg:golang/github.com/tianon/gosu@v0.0.0-20261025094355-29b939aa5bd4': 'Apache-2.0',
    'pkg:golang/github.com/moby/sys/user@v0.4.1': 'Apache-2.0',
    'pkg:golang/golang.org/x/sys@v0.1.0': 'BSD-3-Clause',
    'pkg:golang/stdlib@v1.27.3': 'BSD-3-Clause',
    'pkg:golang/stdlib@v1.27.4': 'BSD-3-Clause',
    'pkg:golang/stdlib@v1.27.5': 'BSD-3-Clause',
}
POSTGRES_GO_NOTICES = {
    'gosu.LICENSE': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    'moby-sys-user.LICENSE': 'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    'x-sys.LICENSE': '2d36597f7117c38b006835ae7f537487207d8ec407aa9d9980794b2030cbc067',
    'x-sys.PATENTS': '96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc',
    'go-stdlib.LICENSE': '911f8f5782931320f5b8d1160a76365b83aea6447ee6c04fa6d5591467db9dad',
    'go-stdlib.PATENTS': '96f408bfae65bf137fc2525d3ecb030271c50c1e90799f87abf8846d8dd505cc',
}
STAGING_POSTGRES_COMPONENTS = {
    'pkg:github/docker-library/postgres@9d15534160ade17f2b6c455a39ee967c49b1937d': (
        'MIT', 'postgres-entrypoint', '87ffd2c45e3f90cfa3407b5c40ef8333e87c3e875e4895f8b64df758198deafc',
    ),
    'pkg:github/pgvector/pgvector@v0.8.6': (
        'PostgreSQL', 'pgvector', '6bba9ebeb73e27477463b05e5ef1bf303bccbddb3db9bbc95905d351604d6a87',
    ),
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def docker(*args):
    return subprocess.check_output(['docker', *args], timeout=60)


def read_sbom(directory, index, scope, commit, *, staging=False, retained_id=None, retained_name=None,
              expected_sbom_sha256=None):
    receipt = json.loads((directory / f'{index}-image.json').read_bytes())
    data = (directory / f'{index}-sbom.cdx.json').read_bytes()
    bom = json.loads(data)
    sbom_sha256 = digest(data)
    if expected_sbom_sha256 is not None:
        require(sbom_sha256 == expected_sbom_sha256, 'Objectstore SBOM differs from the reviewed inventory')
    subject = bom['metadata']['component']
    image_id = receipt['image_id']
    require(isinstance(image_id, str) and re.fullmatch(r'sha256:[0-9a-f]{64}', image_id),
            f'Invalid image ID for {scope}')
    if retained_id is not None:
        image_name = 'postgres' if scope == 'postgres-staging' else scope
        image = receipt['image']
        matches_name = (image == retained_name if retained_name is not None
                        else re.fullmatch(rf'barghsa-{image_name}:vps-[a-z0-9._-]+', image))
        require(image_id == retained_id and matches_name,
                f'Retained {scope} scan does not match the expected image')
    elif staging:
        image_name = 'postgres' if scope == 'postgres-staging' else scope
        image = f'barghsa-{image_name}:vps-{commit}'
        if scope in ('app', 'web'):
            image += '-' + image_id.removeprefix('sha256:')
    else:
        image = f'barghsa-ci-{scope}:{commit}'
    ids = [p['value'] for p in subject['properties'] if p['name'] == 'aquasecurity:trivy:ImageID']
    require(
        receipt['image'] == subject['name'] == image
        and bom['bomFormat'] == 'CycloneDX'
        and receipt['blocked'] is False
        and sbom_sha256 == receipt['sbom_sha256']
        and ids == [image_id]
        and docker('image', 'inspect', '--format', '{{.Id}}', retained_id or image).decode().strip() == image_id,
        f'Invalid SBOM receipt or changed image for {scope}',
    )
    require(isinstance(bom['components'], list) and bom['components'], f'Empty SBOM for {scope}')
    return image_id, bom


def image_components(bom, verified_licenses=None):
    verified_licenses = verified_licenses or {}
    components = bom['components']
    package_refs = {entry['bom-ref'] for entry in components if entry.get('purl')}
    dependencies = {entry['ref']: entry['dependsOn'] for entry in bom['dependencies']}
    for entry in components:
        # This is the distribution label. Its installed packages have individual entries.
        if entry['type'] == 'operating-system' and entry.get('purl') is None:
            continue
        identity = entry.get('purl')
        if identity in FIRST_PARTY:
            continue
        if identity is None and entry['type'] == 'application' and not entry.get('licenses'):
            # Trivy emits a Go executable node above the package representing its main module.
            children = dependencies.get(entry['bom-ref'], [])
            if (children and set(children) <= package_refs
                    and {'name': 'aquasecurity:trivy:Type', 'value': 'gobinary'} in entry.get('properties', [])):
                continue
        require(isinstance(identity, str) and identity.startswith('pkg:'), 'Missing SBOM package URL')
        licenses = []
        for entry_license in entry.get('licenses', []):
            license_data = entry_license.get('license', {})
            value = entry_license.get('expression') or license_data.get('id') or license_data.get('name')
            require(isinstance(value, str) and bool(value.strip()), f'Invalid license entry for {identity}')
            licenses.append(value)
        if not licenses and identity in verified_licenses:
            licenses.append(verified_licenses[identity])
        yield identity, tuple(sorted(set(licenses)))


def archive_files(container, path):
    with tarfile.open(fileobj=io.BytesIO(docker('cp', f'{container}:{path}', '-'))) as archive:
        return {
            str(PurePosixPath(*PurePosixPath(member.name).parts[1:])): archive.extractfile(member).read()
            for member in archive.getmembers() if member.isfile()
        }


def verify_app_notices(image_id, components):
    container = docker('create', image_id).decode().strip()
    try:
        sharp_packages = [entry['purl'] for entry in components
                          if (entry.get('purl') or '').startswith('pkg:npm/%40img/sharp-libvips-')]
        if sharp_packages:
            require(all(purl.endswith('@1.3.4') for purl in sharp_packages), 'Unverified libvips notice version')
            sharp = archive_files(container, '/app/licenses/sharp-libvips/1.3.4')
            require(digest(sharp['LICENSE.txt']) == 'b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1'
                    and digest(sharp['THIRD-PARTY-NOTICES.txt']) == '6f0d5086e3bcbee12bcdacf5878b31d1104002aeecaeb241d3fff466108082fe',
                    'Incorrect libvips notices')
        verified = {}
        for entry in components:
            identity = entry.get('purl')
            if identity not in APP_MIT_NOTICES or entry.get('licenses'):
                continue
            paths = [p['value'] for p in entry['properties'] if p['name'] == 'aquasecurity:trivy:FilePath']
            require(len(paths) == 1 and paths[0].startswith('app/')
                    and PurePosixPath(paths[0]).name == 'package.json'
                    and '..' not in PurePosixPath(paths[0]).parts, f'Invalid package path for {identity}')
            notice = PurePosixPath('/', paths[0]).with_name('LICENSE')
            contents = list(archive_files(container, str(notice)).values())
            require(len(contents) == 1 and digest(contents[0]) == APP_MIT_NOTICES[identity],
                    f'Incorrect MIT notice for {identity}')
            verified[identity] = 'MIT'
        return verified
    finally:
        docker('rm', '-v', container)


def verify_postgres_notices(image_id, *, staging=False):
    container = docker('create', image_id).decode().strip()
    try:
        notices = archive_files(container, '/usr/local/share/licenses/gosu')
        require({name: digest(data) for name, data in notices.items()} == POSTGRES_GO_NOTICES,
                'Missing or incorrect PostgreSQL Go notices')
        if staging:
            for identity, (_, directory, expected) in STAGING_POSTGRES_COMPONENTS.items():
                component = archive_files(container, f'/usr/local/share/licenses/{directory}')
                require(digest(component['LICENSE']) == expected, f'Incorrect staging PostgreSQL license for {identity}')
        return POSTGRES_GO_LICENSES
    finally:
        docker('rm', '-v', container)


def browser_components(manifests, dist, commit):
    for shell, prefix in (('app', ''), ('auth', 'auth/')):
        require(json.loads(dist[prefix + 'release.json'])['commit'] == commit, f'Wrong {shell} build')
        for notice, expected in NOTICES.items():
            require(
                digest(dist[prefix + 'assets/licenses/' + notice]) == expected,
                f'Incorrect {notice} in {shell} shell',
            )
        fonts = [digest(data) for path, data in dist.items()
                 if path.startswith('auth/') == (shell == 'auth')
                 and PurePosixPath(path).suffix.lower() in FONT_EXTENSIONS]
        require(sorted(fonts) == sorted(FONT_FILES), f'Unknown or missing font files in {shell} shell')
        for font in set(FONT_FILES.values()):
            yield shell, f'pkg:npm/%40fontsource-variable/{font}', ('OFL-1.1',)

        inventory = json.loads(manifests[shell + '.json'])
        require(inventory['shell'] == shell and isinstance(inventory['packages'], list)
                and inventory['packages'], f'Empty or wrong package inventory for {shell}')
        for package in inventory['packages']:
            name, version, license_name = package['name'], package['version'], package['license']
            require(isinstance(name, str) and name and isinstance(version, str) and version
                    and (license_name is None or isinstance(license_name, str)), 'Invalid browser package metadata')
            identity = f'pkg:npm/{quote(name, safe="/")}@{quote(version, safe="")}'
            if identity in FIRST_PARTY:
                continue
            # Select the exact Apache option only after checking its bundled notice above.
            if (identity in ('pkg:npm/dompurify@3.4.17', 'pkg:npm/dompurify@3.5.0')
                    and license_name == '(MPL-2.0 OR Apache-2.0)'):
                license_name = 'Apache-2.0'
            yield shell, identity, (license_name,) if license_name else ()


def read_approvals(path):
    approvals = {}
    entries = json.loads(path.read_bytes())
    require(isinstance(entries, list), 'Package approvals must be an array')
    for entry in entries:
        scope, identity, licenses = entry['scope'], entry['purl'], entry['licenses']
        require(scope in (*IMAGE_SCOPES, OBJECTSTORE_SCOPE, 'browser') and isinstance(identity, str)
                and re.fullmatch(r'pkg:[^\s*]+@[^\s*]+', identity)
                and isinstance(licenses, list) and all(isinstance(x, str) and x for x in licenses),
                'Approval must match an exact package, scope and observed license set')
        require(all(isinstance(entry[key], str) and entry[key].strip()
                    for key in ('approvedBy', 'reference', 'conditions')), 'Incomplete package approval')
        key = (scope, identity, tuple(sorted(set(licenses))))
        require(key not in approvals, 'Duplicate package approval')
        approvals[key] = entry
    return approvals


def disposition(scope, identity, licenses, approvals):
    if licenses and ALLOWED.issuperset(licenses):
        return 'allowed', None
    approval = approvals.get((scope, identity, licenses))
    if approval:
        return 'approved', approval['reference']
    return 'review-required', None


def audit_objectstore(directory, commit, approvals, inventory, source_bundle):
    image_id, bom = read_sbom(directory, 1, OBJECTSTORE_SCOPE, commit,
                             retained_id=inventory['image_id'], retained_name=inventory['scan_image'],
                             expected_sbom_sha256=inventory['sbom_sha256'])
    bundle_hash = hashlib.sha256()
    with source_bundle.open('rb') as archive:
        for chunk in iter(lambda: archive.read(1024 * 1024), b''):
            bundle_hash.update(chunk)
    require(bundle_hash.hexdigest() == inventory['source_bundle_sha256'],
            'Objectstore source and notice bundle differs from the verified archive')

    scanned = list(image_components(bom))
    reviewed = inventory['licenses']
    require(len(scanned) == len(reviewed) and set(reviewed) == {identity for identity, _ in scanned},
            'Objectstore package list differs from the reviewed inventory')
    packages = []
    for identity, observed in sorted(scanned):
        declarations = reviewed[identity]
        require(isinstance(declarations, list) and declarations
                and all(isinstance(name, str) and name.strip() for name in declarations),
                f'Objectstore license evidence is missing for {identity}')
        licenses = tuple(sorted(set(declarations)))
        require(not observed or observed == licenses, f'Objectstore license set changed for {identity}')
        status, reference = disposition(OBJECTSTORE_SCOPE, identity, licenses, approvals)
        packages.append({'scope': OBJECTSTORE_SCOPE, 'purl': identity, 'licenses': licenses,
                         'locations': [OBJECTSTORE_SCOPE], 'status': status, 'approval': reference})
    return {'commit': commit, 'images': {OBJECTSTORE_SCOPE: image_id}, 'packages': packages}


def audit(directory, commit, approvals, staging=None, *, retained_ids=None):
    scopes = {}
    items = {}
    image_scopes = RETAINED_SCOPES if retained_ids is not None else (
        IMAGE_SCOPES if staging is None else STAGING_SCOPES[staging]
    )
    for index, scope in enumerate(image_scopes, 1):
        image_id, bom = read_sbom(directory, index, scope, commit, staging=staging is not None,
                                  retained_id=retained_ids[scope] if retained_ids else None)
        scopes[scope] = image_id
        verified_licenses = None
        if scope == 'app':
            verified_licenses = verify_app_notices(image_id, bom['components'])
        elif scope in ('postgres', 'postgres-staging'):
            verified_licenses = verify_postgres_notices(image_id, staging=scope == 'postgres-staging')
        for identity, licenses in image_components(bom, verified_licenses):
            items.setdefault((scope, identity, licenses), set()).add(scope)
        if scope == 'postgres-staging':
            for identity, (license_name, _, _) in STAGING_POSTGRES_COMPONENTS.items():
                items.setdefault((scope, identity, (license_name,)), set()).add(scope)
    expected = set(image_scopes)
    if retained_ids is None:
        container = docker('create', scopes['web']).decode().strip()
        try:
            manifests = archive_files(container, '/app/browser-license-inventory')
            dist = archive_files(container, '/app/dist')
        finally:
            docker('rm', '-v', container)
        for shell, identity, licenses in browser_components(manifests, dist, commit):
            items.setdefault(('browser', identity, licenses), set()).add(shell)
        expected.add('browser')
    records = []
    for (scope, identity, licenses), locations in sorted(items.items()):
        status, reference = disposition(scope, identity, licenses, approvals)
        records.append({'scope': scope, 'purl': identity, 'licenses': licenses,
                        'locations': sorted(locations), 'status': status, 'approval': reference})
    require(expected == {record['scope'] for record in records},
            'Incomplete release license inventory')
    return {'commit': commit, 'images': scopes, 'packages': records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('scan_directory', type=Path)
    parser.add_argument('commit')
    parser.add_argument('--report', type=Path, required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--report-only', action='store_true', help='Report policy blockers during ordinary direct-main development')
    mode.add_argument('--staging-local', choices=STAGING_SCOPES, help='Check all images built for local staging deployment')
    mode.add_argument('--staging-retained', nargs=2, metavar=('POSTGRES_ID', 'CLAMAV_ID'),
                      help='Check exact retained staging images already available in local Docker')
    mode.add_argument('--staging-objectstore', type=Path, metavar='SOURCE_BUNDLE',
                      help='Check the reviewed storage image and matching source and notice bundle')
    args = parser.parse_args()
    try:
        require(re.fullmatch(r'[0-9a-f]{40}', args.commit), 'Expected a full release commit SHA')
        policy = Path(__file__).resolve().parents[1] / 'deploy/licenses/release-approvals.json'
        approvals = read_approvals(policy)
        if args.staging_objectstore is not None:
            inventory = json.loads(policy.with_name('objectstore-inventory.json').read_bytes())
            result = audit_objectstore(args.scan_directory, args.commit, approvals, inventory,
                                       args.staging_objectstore)
        elif args.staging_retained is not None:
            retained_ids = dict(zip(RETAINED_SCOPES, args.staging_retained))
            result = audit(args.scan_directory, args.commit, approvals, retained_ids=retained_ids)
        else:
            result = audit(args.scan_directory, args.commit, approvals, args.staging_local)
        args.report.write_text(json.dumps(result, indent=2) + '\n')
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError, tarfile.TarError) as error:
        print(f'License inventory check failed: {error}', file=sys.stderr)
        return 2
    blockers = sum(entry['status'] == 'review-required' for entry in result['packages'])
    print(f'Licenses: {len(result["packages"])} exact package/scope entries, {blockers} require review')
    return 1 if blockers and not args.report_only else 0


if __name__ == '__main__':
    sys.exit(main())
