'use strict';

(() => {
  const L=()=>window.IRGELocale;
  const count=(n,noun)=>n+' '+noun+(Number(n)===1?'':'s');
  const simple=(ru,en,kk)=>L().t(ru,en,kk);
  const copy=(ru,en,kk)=>simple(ru,en,kk);
  const variant=(n,lang)=>lang==='kk'?n+'-нұсқа':'Option '+n;
  window.IRGEPatterns=[
    [/^Вариант (\d+)(?: · (.+))?$/,([,n,tail],lang)=>variant(n,lang)+(tail?' · '+L().translate(tail):'')],
    [/^(Открыть 3D|Запросить 3D|Выбрать этот дом|Интерьер|Фасад) · Вариант (\d+)$/,([,verb,n],lang)=>L().translate(verb)+' · '+variant(n,lang)],
    [/^К варианту (\d+)$/,([,n],lang)=>copy('К варианту '+n,'View option '+n,n+'-нұсқаны көру')],
    [/^Открыть: Вариант (\d+)$/,([,n])=>copy('Открыть: Вариант '+n,'View option '+n,n+'-нұсқаны көру')],
    [/^Выбрать вариант (\d+)$/,([,n])=>copy('Выбрать вариант '+n,'Choose option '+n,n+'-нұсқаны таңдау')],
    [/^Готово (\d+) из (\d+) домов$/,([,a,b])=>copy('',a+' of '+b+' homes ready',b+' үйдің '+a+' дайын')],
    [/^(\d+) из (\d+) домов готовы(?:\. Требуют внимания: (\d+)\.| с фасадом и интерьером\.)$/,([,a,b,c])=>copy('',a+' of '+b+' homes ready'+(c?' · '+c+(c==='1'?' needs':' need')+' attention':' with exterior and interior previews'),b+' үйдің '+a+' дайын'+(c?' · '+c+' тексеруді қажет етеді':''))],
    [/^Фасады и интерьеры готовы для (\d+) из (\d+) домов$/,([,a,b])=>copy('','Exterior and interior previews ready for '+a+' of '+b+' homes',b+' үйдің '+a+' суреті дайын')],
    [/^Полностью готовы (\d+) из (\d+) вариантов\. Для остальных подготовка ещё не завершена\.$/,([,a,b])=>copy('',a+' of '+b+' options are ready to explore. The others are still being prepared.',b+' нұсқаның '+a+' дайын.')],
    [/^По вашему запросу найдено (\d+) из 5 вариантов\.(.*)$/,([,n,tail])=>copy('','We found '+n+' of 5 options for your brief.', 'Сұрауыңыз бойынша '+n+' нұсқа табылды.')+(tail.trim()?' '+L().translate(tail.trim()):'')],
    [/^3D доступно для (\d+) из (\d+) вариантов\..*$/,([,a,b])=>copy('','3D is ready for '+a+' of '+b+' options. Use Floor plans to review all layouts.',b+' нұсқаның '+a+' үшін 3D қолжетімді.')],
    [/^У (\d+) из (\d+) вариантов пока нет изображений\..*$/,([,a,b])=>copy('','Previews are unavailable for '+a+' of '+b+' options. Explore them in 3D or use Floor plans.')],
    [/^Примерно (\d+)–(\d+) мин по замерам очереди\.$/,([,a,b])=>copy('','About '+a+'–'+b+' minutes, based on recent jobs.')],
    [/^(Жилая площадь|Дом из демо IRGE|Демо-дом|Дом|Гостиная|Коридор) (.+)$/,([,prefix,value])=>copy('',(L().translate(prefix)===prefix?({Дом:'Home','Жилая площадь':'Living area','Дом из демо IRGE':'IRGE demo home'})[prefix]??prefix:L().translate(prefix))+' '+L().translate(value),L().translate(prefix)+' '+L().translate(value))],
    [/^(Спальня|Санузел|Ванная|Кладовая|Сп\.) (\d+)$/,([,name,n])=>(name==='Сп.'?copy('','Bed','Жатын бөлме'):L().translate(name))+' '+n],
    [/^Открыть: (.+)$/,([,name])=>copy('','Open ','Ашу: ')+L().translate(name)],
    [/^3D готово у (\d+) из (\d+) вариантов$/,([,a,b])=>copy('','3D ready for '+a+' of '+b+' options',b+' нұсқаның '+a+' үшін 3D дайын')],
    [/^Вопрос (\d+) из (\d+)$/,([,a,b])=>copy('','Question '+a+' of '+b,b+' сұрақтың '+a)],
    [/^Запрос · (.+)$/,([,value])=>copy('','Brief · ','Сұрау · ')+value.split(' · ').map(part=>L().translate(part)).join(' · ')],
    [/^(\d+) чел\.$/,([,n])=>copy('',n+(Number(n)===1?' person':' people'),n+' адам')],
    [/^Спальни: (\d+)$/,([,n])=>copy('',count(n,'bedroom'),n+' жатын бөлме')],
    [/^Санузлы: (\d+)$/,([,n])=>copy('',count(n,'bathroom'),n+' жуыну бөлмесі')],
    [/^Загружаем проверенную модель · ([\d.,]+) из ([\d.,]+) МБ$/,([,a,b])=>copy('','Loading the verified model · '+a+' of '+b+' MB')],
    [/^Въезд · (.+)$/,([,v])=>copy('','Driveway access · ','Кіру · ')+L().translate(v)],
  ];
})();
