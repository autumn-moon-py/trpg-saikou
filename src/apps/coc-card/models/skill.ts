import type { Skill } from '../types/skill'
import type { SkillGroupName } from '../types/skillGroup'
import type { SkillGroups } from '../types/formattedSkill'
import type { COCPlayerCharacter, SkillPoint } from '../types/character'
import type { COCCardViewData } from '../types/viewData'
import type { RuleSet } from '../types/rules'

import { skills, skillNameAlias } from '../constants/skill'
import { revisedSkills, revisedSkillNameAlias } from '../constants/skillRevised'
import { skillGroups as groups, skillGroupOrder } from '../constants/skillGroup'
import { revisedSkillGroups, revisedSkillGroupOrder } from '../constants/skillGroupRevised'
import { getJob } from './job'
import { DEFAULT_RULES } from '../types/rules'

function getFormattedSkillGroups ( {
    skills,
    groups,
    groupOrder,
}: {
    skills: Skill[]
    groups: Record<SkillGroupName, string[]>
    groupOrder: SkillGroupName[]
} ): SkillGroups
{
    const skillsMap = new Map<string, Skill>()
    skills.forEach( ( skill ) =>
    {
        skillsMap.set( skill.name, skill )
    } )

    const table = groupOrder.map( ( groupName ) =>
    {
        const groupSkillNames = groups[ groupName ]
        const groupSkills = groupSkillNames.map( ( skillName ) =>
        {
            return skillsMap.get( skillName )!
        } )
        return {
            groupName,
            groupSkills,
        }
    } )
    return table
}

export const skillGroups = getFormattedSkillGroups( {
    skills,
    groups: groups,
    groupOrder: skillGroupOrder,
} )

const revisedSkillGroupsFormatted = getFormattedSkillGroups( {
    skills: revisedSkills,
    groups: revisedSkillGroups,
    groupOrder: revisedSkillGroupOrder,
} )

/** 按规则集获取技能分组 */
export function getSkillGroups ( rules: RuleSet = DEFAULT_RULES ): SkillGroups
{
    return rules.revisedSkills ? revisedSkillGroupsFormatted : skillGroups
}

/** 按规则集获取技能列表 */
export function getSkills ( rules: RuleSet = DEFAULT_RULES ): Skill[]
{
    return rules.revisedSkills ? revisedSkills : skills
}

export const dynamicInitFormulas: Record<string, ( pc: COCPlayerCharacter ) => number> = {
    母语: ( pc ) => pc.attributes.edu || 0,
    闪避: ( pc ) => Math.floor( ( pc.attributes.dex || 0 ) / 2 ),
    安抚: ( pc ) => Math.floor( ( pc.attributes.app || 0 ) / 5 ),
}

/** 统计技能在表格中实际占用的行数（分组技能按显示槽位计算） */
function countSkillRows ( skill: Skill ): number
{
    return skill.group ? skill.group.show.length : 1
}

/**
 * 计算技能表左右两栏的分割点。
 * 两栏行数差越大，行高被拉伸得越不一致（横线错位），
 * 因此取行数最接近的分割点；行数差相同时优先采用 preferred。
 */
export function getSkillTableSplitIndex (
    groups: SkillGroups,
    preferred = 6,
): number
{
    const rowCounts = groups.map( ( { groupSkills } ) =>
        groupSkills.reduce( ( sum, skill ) => sum + countSkillRows( skill ), 0 ),
    )
    const total = rowCounts.reduce( ( sum, count ) => sum + count, 0 )
    let best = Math.min( preferred, rowCounts.length - 1 )
    let bestDiff = Infinity
    let leftCount = 0
    for ( let i = 0; i < rowCounts.length - 1; i++ )
    {
        leftCount += rowCounts[ i ]
        const diff = Math.abs( total - leftCount * 2 )
        const better = diff < bestDiff
        const tiedButCloser =
            diff === bestDiff && Math.abs( i + 1 - preferred ) < Math.abs( best - preferred )
        if ( better || tiedButCloser )
        {
            bestDiff = diff
            best = i + 1
        }
    }
    return best
}

/** 按技能名查找静态基础值（含别名匹配） */
function buildSkillInitMap ( skillList: Skill[], aliases: Record<string, string[]> )
{
    const map = new Map<string, number>()
    skillList.forEach( ( skill ) =>
    {
        if ( skill.init ) map.set( skill.name, skill.init )
        // 别名
        const skillAliases = aliases[ skill.name ]
        if ( skillAliases )
        {
            skillAliases.forEach( ( alias ) =>
            {
                if ( skill.init ) map.set( alias, skill.init )
            } )
        }
        // 子技能
        if ( skill.group?.skills )
        {
            skill.group.skills.forEach( ( child ) =>
            {
                if ( child.init ) map.set( child.name, child.init )
            } )
        }
    } )
    return map
}

const skillInitMap = buildSkillInitMap( skills, skillNameAlias )
const revisedSkillInitMap = buildSkillInitMap( revisedSkills, revisedSkillNameAlias )

/** 根据技能名获取基础值，优先动态公式，其次静态定义，兜底 0 */
export function getSkillInit (
    name: string,
    pc?: COCPlayerCharacter,
    rules: RuleSet = DEFAULT_RULES,
    jobName?: string,
): number
{
    if ( !name ) return 0
    // 修订规则下，信用评级基础值取职业固定值
    if ( rules.revisedOccupations && name === '信用评级' && jobName )
    {
        const job = getJob( jobName, rules )
        if ( job ) return job.wealth[ 0 ]
    }
    if ( pc && name in dynamicInitFormulas )
    {
        return dynamicInitFormulas[ name ]( pc )
    }
    const initMap = rules.revisedSkills ? revisedSkillInitMap : skillInitMap
    return initMap.get( name ) ?? 0
}

/** 补齐当前规则下所有分组技能的显示槽位，保留卡片中已有的子技能名 */
export function ensureShowingChildSkills (
    viewData: COCCardViewData,
    rules: RuleSet = DEFAULT_RULES,
)
{
    const map = viewData.showingChildSkills ?? {}
    getSkills( rules ).forEach( ( skill ) =>
    {
        if ( !skill.group ) return
        const slots = map[ skill.name ]
        if ( !slots )
        {
            map[ skill.name ] = [ ...skill.group.show ]
            return
        }
        while ( slots.length < skill.group.show.length ) slots.push( '' )
    } )
    viewData.showingChildSkills = map
}

export function resetShowingChildSkills (
    viewData?: COCCardViewData,
    rules: RuleSet = DEFAULT_RULES,
)
{
    // 同时保留两套分组的键，避免切换规则时旧卡片子技能丢失
    const primary = rules.revisedSkills ? revisedSkills : skills
    const secondary = rules.revisedSkills ? skills : revisedSkills
    const map: Record<string, string[]> = {}
    secondary.forEach( ( skill ) =>
    {
        if ( skill.group ) map[ skill.name ] = [ ...skill.group.show ]
    } )
    primary.forEach( ( skill ) =>
    {
        if ( skill.group ) map[ skill.name ] = [ ...skill.group.show ]
    } )
    if ( viewData )
    {
        viewData.showingChildSkills = map
    }
    return map
}

// TODO 骰娘指令
// 获取 pc 的数据，返回这个结构的字符串
// 第一部分——属性：力量60str60敏捷60dex60……
// 第二部分——衍生属性：hp12体力12mp12魔法12san60理智60san值60
// 第三部分——技能：母语60英语60日语40汽车驾驶25……
export function getDiceMaidStString (
    pc: COCPlayerCharacter,
    viewData: COCCardViewData,
    rules: RuleSet = DEFAULT_RULES,
)
{
    const { attributes, deriveAttributes, skillPoints, battleAttributes } = pc
    const {
        str = 0,
        con = 0,
        siz = 0,
        dex = 0,
        app = 0,
        int = 0,
        pow = 0,
        edu = 0,
        luc = 0,
    } = attributes
    const {
        hp = { start: 0 },
        mp = { start: 0 },
        sanity: san = { now: 0, start: 0 },
    } = deriveAttributes || {}
    const sanNow = san.now == null || san.now === '' ? san.start : san.now
    const mov = battleAttributes?.mov ?? ''
    // 精神固化：0 未激活，1 激活
    const hardened = pc.status?.mental?.hardened ? 1 : 0
    // 骰娘导入 带名字
    const attributesString = `${ pc.name }-力量${ str }str${ str }敏捷${ dex }dex${ dex }体质${ con }con${ con }外貌${ app }app${ app }智力${ int }灵感${ int }int${ int }意志${ pow }pow${ pow }体型${ siz }siz${ siz }教育${ edu }edu${ edu }幸运${ luc }运气${ luc }luck${ luc }`
    const deriveAttributesString = `hp${ hp.start }体力${ hp.start }mp${ mp.start }魔法${ mp.start }san${ sanNow }理智${ sanNow }理智值${ sanNow }san值${ sanNow }mov${ mov }移动力${ mov }精神固化${ hardened }`
    let skillString = ''

    const pcPointsMap: Record<string, SkillPoint> = {}
    skillPoints.forEach( ( [ fullName, skillPoint ] ) =>
    {
        let skillName: string
        let childSkillName: string | undefined
        let childSkillPosition: number | undefined
        if ( Array.isArray( fullName ) )
        {
            [ skillName, , childSkillPosition ] = fullName
            childSkillName = viewData.showingChildSkills[ skillName ]?.[ childSkillPosition ]
        } else
        {
            skillName = fullName
        }
        const mapKey = childSkillName ? `${ skillName }-${ childSkillName }` : skillName
        pcPointsMap[ mapKey ] = skillPoint
    } )

    const skillList = getSkills( rules )
    const aliases = rules.revisedSkills ? revisedSkillNameAlias : skillNameAlias
    skillList.forEach( ( skill ) =>
    {
        const { name, displayName, group } = skill
        let realInit = getSkillInit( name, pc, rules, pc.job )
        const dispName = displayName ?? name

        if ( !group )
        {
            const point = pcPointsMap[ name ]
            let total = 0
            if ( point )
            {
                const { b = name ? realInit : 0, p = 0, i = 0, g = 0 } = point
                total = b + p + i + g
            } else
            {
                total = realInit
            }
            skillString += `${ dispName }${ total }`
            // aliases
            const skillAliases = aliases[ name ]
            if ( skillAliases )
            {
                skillString += skillAliases.map( ( alias ) => `${ alias }${ total }` ).join( '' )
            }
            delete pcPointsMap[ name ]
        } else
        {
            let total = 0
            // viewData
            viewData.showingChildSkills[ name ]?.forEach( ( childSkillName ) =>
            {
                if ( !childSkillName ) return
                const mapKey = `${ name }-${ childSkillName }`
                const point = pcPointsMap[ mapKey ]
                if ( name )
                {
                    realInit = getSkillInit( childSkillName, pc, rules, pc.job ) || realInit
                }
                if ( point )
                {
                    const { b = name ? realInit : 0, p = 0, i = 0, g = 0 } = point
                    total = b + p + i + g
                } else if ( group.show.includes( childSkillName ) )
                {
                    total = realInit
                }
                if ( childSkillName != '步/霰' )
                {
                    skillString += `${ childSkillName }${ total }`
                }
                // aliases
                const childAliases = aliases[ childSkillName ]
                if ( childAliases )
                {
                    skillString += childAliases.map( ( alias ) => `${ alias }${ total }` ).join( '' )
                }
                delete pcPointsMap[ mapKey ]
            } )
            // special cases
            if ( name === '母语' )
            {
                if ( total )
                {
                    skillString += `母语${ total }`
                } else
                {
                    const point = pcPointsMap[ name ]
                    if ( point )
                    {
                        const { b = name ? realInit : 0, p = 0, i = 0, g = 0 } = point
                        skillString += `母语${ b + p + i + g }`
                    } else
                    {
                        skillString += `母语${ realInit }`
                    }
                }
            }
        }
    } )

    return `${ attributesString }${ deriveAttributesString }${ skillString }`
}
