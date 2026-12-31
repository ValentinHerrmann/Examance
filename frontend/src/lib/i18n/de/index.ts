// German catalog — the source of truth. Adding a key here makes every other catalog fail to type-check until it is translated too.
import { common } from './common';
import { nav } from './nav';
import { statusBar } from './statusBar';
import { storagePolicy } from './storagePolicy';
import { settings } from './settings';
import { errors } from './errors';
import { auth } from './auth';
import { workspace } from './workspace';
import { dashboard } from './dashboard';
import { exam } from './exam';
import { exercises } from './exercises';
import { grading } from './grading';
import { scanning } from './scanning';
import { stats } from './stats';
import { admin } from './admin';
import { legal } from './legal';
import { editor } from './editor';
import { misc } from './misc';
import { help } from './help';
import { security } from './security';
import { logo } from './logo';
import { latexPackages } from './latexPackages';
import { exportNs } from './export';
import { about } from './about';
import { maintenance } from './maintenance';
import { layoutReport } from './layoutReport';
import { snippets } from './snippets';
import { domainMove } from './domainMove';
import { trash } from './trash';
import { sharing } from './sharing';
import { lms } from './lms';
import { review } from './review';
import { signup } from './signup';
import { agents } from './agents';
import { versions } from './versions';
import { courses } from './courses';
import { gradebook } from './gradebook';
import { participation } from './participation';
import { collected } from './collected';
import { home } from './home';
import { rubrics } from './rubrics';
import { forks } from './forks';
import { examSharing } from './examSharing';
import { modules } from './modules';
import { demo } from './demo';

export const de = {
    common,
    nav,
    statusBar,
    storagePolicy,
    settings,
    errors,
    auth,
    workspace,
    dashboard,
    exam,
    exercises,
    grading,
    scanning,
    stats,
    admin,
    legal,
    editor,
    misc,
    help,
    security,
    logo,
    latexPackages,
    export: exportNs,
    about,
    maintenance,
    layoutReport,
    snippets,
    domainMove,
    trash,
    sharing,
    lms,
    review,
    signup,
    agents,
    versions,
    courses,
    gradebook,
    participation,
    collected,
    home,
    rubrics,
    forks,
    examSharing,
    modules,
    demo,
} as const;
